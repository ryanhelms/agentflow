package acpregistry

import (
	"bytes"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strings"
	"unicode/utf8"
)

// MaxIconBytes is the largest icon the copy keeps.
const MaxIconBytes = 64 << 10

var iconID = regexp.MustCompile(`^[a-z][a-z0-9-]{0,63}$`)

// Icon returns the registry's icon of agent id: a small SVG drawing in one
// colour (currentColor), as the registry asks for. It reports false for an
// agent without one, and for a file that SafeIcon refuses.
//
// An icon is a third party's file. The console never puts it in the page as
// markup: it is served as an image and drawn as a CSS mask, where a browser
// runs no script and loads nothing an SVG names.
func Icon(id string) ([]byte, bool) {
	if !iconID.MatchString(id) {
		return nil, false
	}
	b, err := files.ReadFile("v1/icons/" + id + ".svg")
	if err != nil || SafeIcon(b) != nil {
		return nil, false
	}
	return b, true
}

// iconElements are the SVG elements an icon may use: shapes, groups and
// their labels. Nothing that runs, loads, links, animates or styles.
var iconElements = map[string]bool{
	"svg": true, "g": true, "path": true, "circle": true, "ellipse": true, "rect": true, "line": true,
	"polyline": true, "polygon": true, "text": true, "title": true, "desc": true,
}

// iconAttributes are the attributes an icon may carry besides data-*.
var iconAttributes = map[string]bool{
	"xmlns": true, "version": true, "viewBox": true, "width": true, "height": true, "preserveAspectRatio": true, "overflow": true,
	"id": true, "class": true, "transform": true, "opacity": true,
	"fill": true, "fill-rule": true, "fill-opacity": true, "clip-rule": true,
	"stroke": true, "stroke-width": true, "stroke-linecap": true, "stroke-linejoin": true, "stroke-miterlimit": true, "stroke-opacity": true,
	"stroke-dasharray": true, "stroke-dashoffset": true,
	"d": true, "points": true, "cx": true, "cy": true, "r": true, "rx": true, "ry": true, "x": true, "y": true,
	"x1": true, "y1": true, "x2": true, "y2": true, "dx": true, "dy": true,
	"font-family": true, "font-size": true, "font-weight": true, "font-style": true, "text-anchor": true, "letter-spacing": true,
	"dominant-baseline": true,
	// Left by drawing tools; they mean nothing to a browser.
	"t": true, "p-id": true,
}

const svgNamespace = "http://www.w3.org/2000/svg"

// SafeIcon reports why b is not a plain SVG drawing: too large, not UTF-8,
// not well-formed, an element or attribute outside the lists above, or a
// value that names something else (url(...), a link, a script address). A
// document type declaration is allowed only without an internal subset, so
// no entity can be declared.
func SafeIcon(b []byte) error {
	if len(b) == 0 || len(b) > MaxIconBytes {
		return fmt.Errorf("the icon is %d bytes; it must be 1 to %d", len(b), MaxIconBytes)
	}
	if !utf8.Valid(b) {
		return errors.New("the icon is not UTF-8")
	}
	dec := xml.NewDecoder(bytes.NewReader(b))
	dec.Strict = true
	depth, seen := 0, false
	for {
		tok, err := dec.Token()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return fmt.Errorf("the icon is not well-formed: %w", err)
		}
		switch t := tok.(type) {
		case xml.ProcInst:
			if t.Target != "xml" || seen {
				return fmt.Errorf("processing instruction %q", t.Target)
			}
		case xml.Directive:
			if seen || !bytes.HasPrefix(bytes.ToUpper(t), []byte("DOCTYPE SVG")) || bytes.ContainsAny(t, "[<") {
				return errors.New("a declaration other than a plain DOCTYPE svg")
			}
		case xml.StartElement:
			if !seen && t.Name.Local != "svg" {
				return fmt.Errorf("the root element is %q, not svg", t.Name.Local)
			}
			seen = true
			if depth++; depth > 16 {
				return errors.New("elements nested more than 16 deep")
			}
			if t.Name.Space != svgNamespace || !iconElements[t.Name.Local] {
				return fmt.Errorf("element %q is not allowed", t.Name.Local)
			}
			for _, a := range t.Attr {
				if err := safeIconAttr(a); err != nil {
					return err
				}
			}
		case xml.EndElement:
			depth--
		}
	}
	if !seen {
		return errors.New("the icon has no svg element")
	}
	return nil
}

func safeIconAttr(a xml.Attr) error {
	name := a.Name.Local
	switch {
	case a.Name.Space == "xmlns" && (name == "xlink" || name == "svg"):
		// A namespace declaration some tools write; no attribute may use it.
		return nil
	case a.Name.Space != "" && a.Name.Space != svgNamespace:
		return fmt.Errorf("attribute %q is not allowed", a.Name.Space+":"+name)
	case strings.HasPrefix(name, "data-"):
	case !iconAttributes[name]:
		return fmt.Errorf("attribute %q is not allowed", name)
	}
	v := strings.ToLower(a.Value)
	if len(a.Value) > MaxIconBytes || strings.Contains(v, "url(") || strings.Contains(v, "://") && name != "xmlns" ||
		strings.Contains(v, "javascript:") || strings.Contains(v, "data:") || strings.ContainsAny(a.Value, "<>\\") {
		return fmt.Errorf("the value of %q names something outside the drawing", name)
	}
	if name == "xmlns" && a.Value != svgNamespace {
		return errors.New("xmlns is not the SVG namespace")
	}
	return nil
}

// Icons lists the IDs of the agents that have an icon Icon returns.
func Icons() []string {
	entries, _ := files.ReadDir("v1/icons")
	var ids []string
	for _, e := range entries {
		id := strings.TrimSuffix(e.Name(), ".svg")
		if _, ok := Icon(id); ok {
			ids = append(ids, id)
		}
	}
	return ids
}
