package webui

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// The React console reads every projection state through a typed contract
// and a decoder. Both are generated from the Go structs here, so the two
// sides cannot drift. The generated file is output and is not committed:
// `make console` (npm run gen) writes console/src/console/contracts/wire.gen.ts
// with the command below before the console's type check and build, so the
// build fails when the console no longer matches the structs.
// TestConsoleContractsAreGenerated writes it too and fails when the output is
// not stable; TestConsoleContractsDecode proves the decoders keep every field.
//
// To write the file:
//
//	go test -count=1 ./internal/webui/ -run TestConsoleContractsAreGenerated

const contractsFile = "../../console/src/console/contracts/wire.gen.ts"

// contractStates lists each projection with the Go type of its state.
var contractStates = []struct {
	projection string
	state      any
}{
	{"overview", OverviewState{}},
	{ProjectionActivity, ActivityState{}},
	{ProjectionApprovals, ApprovalsState{}},
	{ProjectionTimeline, TimelineState{}},
	{ProjectionTabs, TabsState{}},
	{ProjectionSettings, SettingsState{}},
	{ProjectionPlugins, PluginsState{}},
	{ProjectionHarnesses, HarnessesState{}},
	{ProjectionAI, AIState{}},
}

var (
	timeType = reflect.TypeOf(time.Time{})
	rawType  = reflect.TypeOf(json.RawMessage{})
)

// contractField is one JSON field of a struct, embedded structs flattened.
type contractField struct {
	name     string
	typ      reflect.Type
	optional bool // a pointer, or an interface: absent stays absent
}

func contractFields(t reflect.Type) []contractField {
	var fields []contractField
	for i := range t.NumField() {
		f := t.Field(i)
		tag := f.Tag.Get("json")
		name, _, _ := strings.Cut(tag, ",")
		if name == "-" {
			continue
		}
		if f.Anonymous && name == "" {
			inner := f.Type
			if inner.Kind() == reflect.Pointer {
				inner = inner.Elem()
			}
			if inner.Kind() == reflect.Struct {
				fields = append(fields, contractFields(inner)...)
				continue
			}
		}
		if !f.IsExported() {
			continue
		}
		if name == "" {
			name = f.Name
		}
		typ := f.Type
		optional := false
		if typ.Kind() == reflect.Pointer {
			typ, optional = typ.Elem(), true
		}
		if typ.Kind() == reflect.Interface || typ == rawType {
			optional = true
		}
		fields = append(fields, contractField{name: name, typ: typ, optional: optional})
	}
	return fields
}

// contractWriter collects the struct types reachable from the states.
type contractWriter struct {
	names map[reflect.Type]string
	used  map[string]reflect.Type
	order []reflect.Type
}

func (w *contractWriter) nameOf(t reflect.Type) string {
	if name, ok := w.names[t]; ok {
		return name
	}
	name := t.Name()
	if other, taken := w.used[name]; taken && other != t {
		pkg := filepath.Base(t.PkgPath())
		name = strings.ToUpper(pkg[:1]) + pkg[1:] + name
	}
	w.names[t] = name
	w.used[name] = t
	w.order = append(w.order, t)
	for _, f := range contractFields(t) {
		w.visit(f.typ)
	}
	return name
}

func (w *contractWriter) visit(t reflect.Type) {
	switch {
	case t == timeType || t == rawType:
	case t.Kind() == reflect.Pointer || t.Kind() == reflect.Slice || t.Kind() == reflect.Array || t.Kind() == reflect.Map:
		w.visit(t.Elem())
	case t.Kind() == reflect.Struct:
		w.nameOf(t)
	}
}

// tsType is the TypeScript type of a decoded Go value.
func (w *contractWriter) tsType(t reflect.Type) string {
	switch {
	case t == timeType:
		return "string"
	case t == rawType || t.Kind() == reflect.Interface:
		return "unknown"
	}
	switch t.Kind() {
	case reflect.Pointer:
		return w.tsType(t.Elem())
	case reflect.String:
		return "string"
	case reflect.Bool:
		return "boolean"
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64, reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Float32, reflect.Float64:
		return "number"
	case reflect.Slice, reflect.Array:
		inner := w.tsType(t.Elem())
		if strings.Contains(inner, " ") {
			inner = "(" + inner + ")"
		}
		return "readonly " + inner + "[]"
	case reflect.Map:
		return "Readonly<Record<string, " + w.tsType(t.Elem()) + ">>"
	case reflect.Struct:
		return w.nameOf(t)
	}
	panic("console contracts: no TypeScript type for " + t.String())
}

// decoder is the TypeScript expression that reads a value of t from `from`.
func (w *contractWriter) decoder(t reflect.Type) string {
	switch {
	case t == timeType:
		return "text"
	case t == rawType || t.Kind() == reflect.Interface:
		return "anything"
	}
	switch t.Kind() {
	case reflect.Pointer:
		return w.decoder(t.Elem())
	case reflect.String:
		return "text"
	case reflect.Bool:
		return "flag"
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64, reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Float32, reflect.Float64:
		return "count"
	case reflect.Slice, reflect.Array:
		if isContractStruct(t.Elem()) {
			return "rows(" + w.decoder(t.Elem()) + ")"
		}
		return "list(" + w.decoder(t.Elem()) + ")"
	case reflect.Map:
		return "table(" + w.decoder(t.Elem()) + ")"
	case reflect.Struct:
		return "decode" + w.nameOf(t)
	}
	panic("console contracts: no decoder for " + t.String())
}

// isContractStruct reports whether t is read by a decoder of its own: a struct,
// or a pointer to one, that is neither a time nor free-form JSON.
func isContractStruct(t reflect.Type) bool {
	for t.Kind() == reflect.Pointer {
		t = t.Elem()
	}
	return t.Kind() == reflect.Struct && t != timeType && t != rawType
}

func consoleContracts() []byte {
	w := &contractWriter{names: map[reflect.Type]string{}, used: map[string]reflect.Type{}}
	for _, s := range contractStates {
		w.nameOf(reflect.TypeOf(s.state))
	}
	var b bytes.Buffer
	b.WriteString(`// Generated from the Go projection states by internal/webui/console_contracts_test.go.
// Output, not committed. Do not edit: run
//   make console
//
// One interface and one decoder per Go struct. A decoder takes whatever the
// stream sent and returns the typed state: unknown fields are ignored, a
// missing or wrongly typed field becomes its empty value, and a field that Go
// may leave out (a pointer or free-form JSON) stays undefined. A list of
// objects drops what is not an object, and an optional object that is not an
// object is read as absent.

type Decoder<T> = (raw: unknown) => T;

const isObject = (raw: unknown): boolean => typeof raw === 'object' && raw !== null && !Array.isArray(raw);
const fields = (raw: unknown): Readonly<Record<string, unknown>> => (isObject(raw) ? (raw as Readonly<Record<string, unknown>>) : {});
const text: Decoder<string> = (raw) => (typeof raw === 'string' ? raw : '');
const flag: Decoder<boolean> = (raw) => raw === true;
const count: Decoder<number> = (raw) => (typeof raw === 'number' && Number.isFinite(raw) ? raw : 0);
const anything: Decoder<unknown> = (raw) => raw;
const list = <T>(item: Decoder<T>): Decoder<readonly T[]> => (raw) => (Array.isArray(raw) ? raw.map(item) : []);
const table = <T>(item: Decoder<T>): Decoder<Readonly<Record<string, T>>> => (raw) =>
  Object.fromEntries(Object.entries(fields(raw)).map(([key, value]) => [key, item(value)]));
const rows = <T>(item: Decoder<T>): Decoder<readonly T[]> => (raw) => (Array.isArray(raw) ? raw.filter(isObject).map(item) : []);
const maybe = <T>(item: Decoder<T>): Decoder<T | undefined> => (raw) => (raw === undefined || raw === null ? undefined : item(raw));
const part = <T>(item: Decoder<T>): Decoder<T | undefined> => (raw) => (isObject(raw) ? item(raw) : undefined);
`)
	// nameOf appends while tsType runs, so walk by index.
	for i := 0; i < len(w.order); i++ {
		t := w.order[i]
		name := w.names[t]
		fmt.Fprintf(&b, "\n/** %s.%s */\nexport interface %s {\n", filepath.Base(t.PkgPath()), t.Name(), name)
		fs := contractFields(t)
		for _, f := range fs {
			mark := ""
			if f.optional {
				mark = "?"
			}
			fmt.Fprintf(&b, "  readonly %s%s: %s;\n", tsKey(f.name), mark, w.tsType(f.typ))
		}
		fmt.Fprintf(&b, "}\n\nexport function decode%s(raw: unknown): %s {\n  const o = fields(raw);\n  return {\n", name, name)
		for _, f := range fs {
			d := w.decoder(f.typ)
			if f.optional && isContractStruct(f.typ) {
				d = "part(" + d + ")"
			} else if f.optional {
				d = "maybe(" + d + ")"
			}
			fmt.Fprintf(&b, "    %s: %s(o[%s]),\n", tsKey(f.name), d, strconv.Quote(f.name))
		}
		b.WriteString("  };\n}\n")
	}
	b.WriteString("\n/** The state type of each projection, by its name on the stream. */\nexport interface WireStates {\n")
	for _, s := range contractStates {
		fmt.Fprintf(&b, "  readonly %s: %s;\n", tsKey(s.projection), w.names[reflect.TypeOf(s.state)])
	}
	b.WriteString("}\n\n/** The decoder of each projection's state. */\nexport const WIRE_DECODERS: { readonly [K in keyof WireStates]: Decoder<WireStates[K]> } = {\n")
	for _, s := range contractStates {
		fmt.Fprintf(&b, "  %s: decode%s,\n", tsKey(s.projection), w.names[reflect.TypeOf(s.state)])
	}
	b.WriteString("};\n")
	return b.Bytes()
}

func tsKey(name string) string {
	for i, r := range name {
		if r == '_' || r == '$' || (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (i > 0 && r >= '0' && r <= '9') {
			continue
		}
		return strconv.Quote(name)
	}
	return name
}

var writeContractsOnce sync.Once

// writeContracts writes the generated file once per test run, and only when its
// content changes, so a test that reads it never meets a half-written copy.
func writeContracts(t *testing.T) []byte {
	t.Helper()
	want := consoleContracts()
	writeContractsOnce.Do(func() {
		if got, err := os.ReadFile(contractsFile); err == nil && bytes.Equal(got, want) {
			return
		}
		if err := os.MkdirAll(filepath.Dir(contractsFile), 0o755); err != nil {
			t.Error(err)
			return
		}
		if err := os.WriteFile(contractsFile, want, 0o644); err != nil {
			t.Error(err)
		}
	})
	if t.Failed() {
		t.FailNow()
	}
	return want
}

func TestConsoleContractsAreGenerated(t *testing.T) {
	want := writeContracts(t)
	if !bytes.Equal(want, consoleContracts()) {
		t.Fatal("the generated console contracts differ between two runs: the generator must be deterministic")
	}
	got, err := os.ReadFile(contractsFile)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, want) {
		t.Fatalf("%s was not written as generated", contractsFile)
	}
}

// fillContract sets every field reachable from v to a value that is not its
// zero value, so a field a decoder drops or misnames shows up.
func fillContract(v reflect.Value, n *int) {
	*n++
	switch {
	case v.Type() == timeType:
		v.Set(reflect.ValueOf(time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC).Add(time.Duration(*n) * time.Minute)))
		return
	case v.Type() == rawType:
		v.SetBytes([]byte(`{"free":` + strconv.Itoa(*n) + `}`))
		return
	}
	switch v.Kind() {
	case reflect.Pointer:
		v.Set(reflect.New(v.Type().Elem()))
		fillContract(v.Elem(), n)
	case reflect.Interface:
		v.Set(reflect.ValueOf("free " + strconv.Itoa(*n)))
	case reflect.String:
		v.SetString("s" + strconv.Itoa(*n))
	case reflect.Bool:
		v.SetBool(true)
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		v.SetInt(int64(*n%100 + 1))
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		v.SetUint(uint64(*n%100 + 1))
	case reflect.Float32, reflect.Float64:
		v.SetFloat(float64(*n%100) + 0.5)
	case reflect.Slice:
		v.Set(reflect.MakeSlice(v.Type(), 2, 2))
		for i := range 2 {
			fillContract(v.Index(i), n)
		}
	case reflect.Array:
		for i := range v.Len() {
			fillContract(v.Index(i), n)
		}
	case reflect.Map:
		v.Set(reflect.MakeMap(v.Type()))
		value := reflect.New(v.Type().Elem()).Elem()
		fillContract(value, n)
		key := reflect.New(v.Type().Key()).Elem()
		key.SetString("k" + strconv.Itoa(*n))
		v.SetMapIndex(key, value)
	case reflect.Struct:
		for i := range v.NumField() {
			if v.Field(i).CanSet() {
				fillContract(v.Field(i), n)
			}
		}
	}
}

// Every state, with each field filled, goes through its TypeScript decoder
// and comes back equal. Node runs the generated file as it is; a machine
// without Node 22.18 or later skips the check (CI's console job has Node).
func TestConsoleContractsDecode(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("node is not installed")
	}
	if out, err := exec.Command(node, "--version").Output(); err != nil || !nodeStripsTypes(string(out)) {
		t.Skipf("node %s cannot run TypeScript files", strings.TrimSpace(string(out)))
	}
	writeContracts(t)
	file, err := filepath.Abs(contractsFile)
	if err != nil {
		t.Fatal(err)
	}
	input := map[string]json.RawMessage{}
	filled := map[string]reflect.Value{}
	n := 0
	for _, s := range contractStates {
		v := reflect.New(reflect.TypeOf(s.state))
		fillContract(v.Elem(), &n)
		body, err := json.Marshal(v.Interface())
		if err != nil {
			t.Fatal(err)
		}
		input[s.projection], filled[s.projection] = body, v
	}
	body, err := json.Marshal(input)
	if err != nil {
		t.Fatal(err)
	}
	script := `import(process.argv[1]).then(async ({WIRE_DECODERS}) => {
  let text = ""; for await (const chunk of process.stdin) text += chunk;
  const input = JSON.parse(text), out = {};
  for (const [name, state] of Object.entries(input)) out[name] = WIRE_DECODERS[name](state);
  // An empty or hostile state decodes to the empty value of every field.
  for (const name of Object.keys(WIRE_DECODERS)) for (const bad of [undefined, null, 7, "x", [], {extra: 1}]) WIRE_DECODERS[name](bad);
  process.stdout.write(JSON.stringify(out));
});`
	cmd := exec.Command(node, "--no-warnings", "--input-type=module", "-e", script, "file://"+filepath.ToSlash(file))
	cmd.Stdin = bytes.NewReader(body)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		t.Fatalf("the decoders did not run: %v\n%s", err, stderr.String())
	}
	var decoded map[string]json.RawMessage
	if err := json.Unmarshal(out, &decoded); err != nil {
		t.Fatal(err)
	}
	names := make([]string, 0, len(filled))
	for name := range filled {
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		back := reflect.New(filled[name].Type().Elem())
		if err := json.Unmarshal(decoded[name], back.Interface()); err != nil {
			t.Errorf("%s: the decoded state is not the Go state: %v", name, err)
			continue
		}
		want, _ := json.Marshal(filled[name].Interface())
		got, _ := json.Marshal(back.Interface())
		if !bytes.Equal(want, got) {
			t.Errorf("%s: the decoder changed the state\nsent %s\n got %s", name, want, got)
		}
	}
}

// nodeStripsTypes reports whether this Node runs a .ts file without a flag
// (22.18, 23.6 and later).
func nodeStripsTypes(version string) bool {
	parts := strings.Split(strings.TrimPrefix(strings.TrimSpace(version), "v"), ".")
	if len(parts) < 2 {
		return false
	}
	major, _ := strconv.Atoi(parts[0])
	minor, _ := strconv.Atoi(parts[1])
	return major > 23 || (major == 23 && minor >= 6) || (major == 22 && minor >= 18)
}
