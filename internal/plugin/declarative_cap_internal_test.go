package plugin

import (
	"strings"
	"testing"
)

// P5.3: a placeholder whose whole value is an object or a list is held to
// the same cap as a string.
func TestWholeValueTemplatesAreCapped(t *testing.T) {
	big := strings.Repeat("x", MaxTemplateBytes)
	for name, payload := range map[string]any{
		"string": big + "x",
		"object": map[string]any{"a": big},
		"list":   []any{big, "y"},
		"nested": map[string]any{"a": []any{map[string]any{"b": big}}},
	} {
		doc := map[string]any{"payload": map[string]any{"v": payload}}
		if _, err := renderString("{{event.payload.v}}", doc, nil, false); err == nil || !strings.Contains(err.Error(), "too long") {
			t.Errorf("%s: %v", name, err)
		}
	}
	doc := map[string]any{"payload": map[string]any{"v": map[string]any{"a": "small"}}}
	v, err := renderString("{{event.payload.v}}", doc, nil, false)
	if m, ok := v.(map[string]any); err != nil || !ok || m["a"] != "small" {
		t.Errorf("a small object: %v %v", v, err)
	}
}
