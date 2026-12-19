package server

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strings"
	"time"
)

// Generic admin CRUD over whitelisted tables/columns. Column names never come from the client
// unchecked: every key is looked up in the spec, and values are type-converted before binding.

type colType int

const (
	cText colType = iota
	cInt
	cBool
	cFloat
	cJSON
	cTime  // nullable timestamp
	cRefID // nullable foreign key
	cList  // text[]: a JSON array or a comma/newline separated string
)

type resource struct {
	table      string
	cols       map[string]colType
	required   []string
	search     []string // ILIKE columns for ?q=
	filters    []string // allowed ?f_<col>= equality filters
	order      string
	listSelect string // optional custom select for list (must alias the table as t0)
	normalize  func(m map[string]any)
}

var resources = map[string]*resource{
	"coupons": {
		table: "coupons",
		cols: map[string]colType{"code": cText, "title": cText, "description": cText, "discount_type": cText, "value": cInt,
			"max_discount_paise": cInt, "min_order_paise": cInt, "usage_limit": cInt, "per_user_limit": cInt,
			"first_order_only": cBool, "partner_id": cRefID, "valid_from": cTime, "valid_to": cTime, "active": cBool,
			"audience_phones": cList, "cities": cList, "inactive_days": cInt},
		required: []string{"code", "value"},
		search:   []string{"code", "title"},
		filters:  []string{"active", "partner_id"},
		order:    "id DESC",
		normalize: func(m map[string]any) {
			if c, ok := m["code"].(string); ok {
				m["code"] = strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(c), " ", ""))
			}
			// keep the last 10 digits of each phone (drops +91 / 0 prefixes and spaces)
			if v, ok := m["audience_phones"]; ok {
				var out []any
				for _, p := range splitList(v) {
					d := strings.Map(func(r rune) rune {
						if r >= '0' && r <= '9' {
							return r
						}
						return -1
					}, p)
					if len(d) >= 10 {
						out = append(out, d[len(d)-10:])
					}
				}
				m["audience_phones"] = out
			}
		},
	},
	"banners": {
		table: "banners",
		cols: map[string]colType{"app": cText, "title": cText, "subtitle": cText, "image_url": cText, "bg_color": cText,
			"action_type": cText, "action_value": cText, "sort": cInt, "active": cBool},
		search: []string{"title"}, filters: []string{"app", "active"}, order: "app, sort, id",
	},
	"categories": {
		table:    "categories",
		cols:     map[string]colType{"name": cText, "icon_url": cText, "emoji": cText, "scope": cText, "sort": cInt, "active": cBool},
		required: []string{"name"}, search: []string{"name"}, filters: []string{"scope", "active"}, order: "scope, sort, id",
	},
	"stories": {
		table: "stories",
		cols: map[string]colType{"title": cText, "thumb_url": cText, "media_url": cText, "media_type": cText, "caption": cText,
			"bg_color": cText, "recipe_id": cRefID, "partner_id": cRefID, "sort": cInt, "active": cBool, "expires_at": cTime},
		required: []string{"title"}, search: []string{"title", "caption"}, filters: []string{"active"}, order: "sort, id",
	},
	"recipes": {
		table: "recipes",
		cols: map[string]colType{"title": cText, "description": cText, "story": cText, "cover_url": cText, "video_url": cText,
			"prep_min": cInt, "cook_min": cInt, "servings": cInt, "difficulty": cText, "is_veg": cBool, "tags": cText,
			"steps": cJSON, "published": cBool},
		required: []string{"title"}, search: []string{"title", "tags"}, filters: []string{"published"}, order: "id DESC",
	},
	"tiffin_plans": {
		table: "tiffin_plans",
		cols: map[string]colType{"partner_id": cRefID, "name": cText, "description": cText, "meal_type": cText, "duration_days": cInt,
			"meals_per_day": cInt, "price_paise": cInt, "menu_preview": cText, "image_url": cText, "is_veg": cBool, "active": cBool},
		required: []string{"partner_id", "name", "duration_days", "price_paise"},
		search:   []string{"name"}, filters: []string{"partner_id", "active"}, order: "id DESC",
		listSelect: `SELECT t0.*, p.business_name AS partner_name FROM tiffin_plans t0 JOIN partners p ON p.id=t0.partner_id`,
	},
	"menu_items": {
		table: "menu_items",
		cols: map[string]colType{"partner_id": cRefID, "category_id": cRefID, "name": cText, "description": cText, "price_paise": cInt,
			"mrp_paise": cInt, "image_url": cText, "is_veg": cBool, "available": cBool, "bestseller": cBool, "kind": cText, "unit": cText},
		required: []string{"partner_id", "name", "price_paise"},
		search:   []string{"name"}, filters: []string{"partner_id", "kind", "available"}, order: "id DESC",
		listSelect: `SELECT t0.*, p.business_name AS partner_name FROM menu_items t0 JOIN partners p ON p.id=t0.partner_id`,
	},
	"partners": { // status changes go through dedicated actions (approve/block) which also revoke sessions
		table: "partners",
		cols: map[string]colType{"owner_name": cText, "business_name": cText, "type": cText, "description": cText, "logo_url": cText,
			"cover_url": cText, "address": cText, "city": cText, "lat": cFloat, "lng": cFloat, "cuisines": cText, "is_pure_veg": cBool,
			"fssai": cText, "is_open": cBool, "featured": cBool, "rating": cFloat, "commission_pct": cFloat, "commission_cap_paise": cInt, "avg_prep_min": cInt, "monthly_fee_paise": cInt},
		search: []string{"business_name", "owner_name", "phone", "city"}, filters: []string{"status", "type", "city", "billing_plan"}, order: "id DESC",
	},
	"riders": { // riders sign up in their app; admins edit details and approve/block via account actions
		table:  "riders",
		cols:   map[string]colType{"name": cText, "city": cText, "vehicle": cText, "vehicle_no": cText, "photo_url": cText},
		search: []string{"name", "phone", "city", "vehicle_no"}, filters: []string{"status", "city", "is_online"}, order: "id DESC",
	},
	"users": {
		table:  "users",
		cols:   map[string]colType{"name": cText, "email": cText, "avatar_url": cText},
		search: []string{"name", "phone", "email"}, filters: []string{"status"}, order: "id DESC",
	},
}

func convertValue(t colType, v any) (any, error) {
	if v == nil {
		switch t {
		case cTime, cRefID, cFloat, cJSON:
			return nil, nil
		case cList:
			return []string{}, nil
		}
		return nil, fmt.Errorf("cannot be empty")
	}
	switch t {
	case cText:
		s, ok := v.(string)
		if !ok {
			return nil, fmt.Errorf("must be text")
		}
		return trimLen(s, 10000), nil
	case cInt, cRefID:
		f, ok := v.(float64)
		if !ok || f != math.Trunc(f) || math.Abs(f) > 1e12 {
			return nil, fmt.Errorf("must be a whole number")
		}
		if t == cRefID && f <= 0 {
			return nil, nil
		}
		return int64(f), nil
	case cFloat:
		f, ok := v.(float64)
		if !ok {
			return nil, fmt.Errorf("must be a number")
		}
		return f, nil
	case cBool:
		b, ok := v.(bool)
		if !ok {
			return nil, fmt.Errorf("must be true/false")
		}
		return b, nil
	case cJSON:
		return json.Marshal(v)
	case cList:
		list := splitList(v)
		if len(list) > 20000 {
			return nil, fmt.Errorf("too many entries")
		}
		return list, nil
	case cTime:
		s, ok := v.(string)
		if !ok {
			return nil, fmt.Errorf("must be a date")
		}
		if s == "" {
			return nil, nil
		}
		for _, layout := range []string{time.RFC3339, "2006-01-02T15:04", "2006-01-02"} {
			if tm, err := time.Parse(layout, s); err == nil {
				return tm, nil
			}
		}
		return nil, fmt.Errorf("invalid date")
	}
	return nil, fmt.Errorf("unsupported")
}

func (s *Server) resourceFor(r *http.Request) (*resource, error) {
	res, ok := resources[r.PathValue("resource")]
	if !ok {
		return nil, errNotFound("unknown resource")
	}
	return res, nil
}

// readFields decodes the body and returns sorted column names + converted values.
func readFields(r *http.Request, res *resource) ([]string, []any, error) {
	in := map[string]any{}
	if err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20)).Decode(&in); err != nil {
		return nil, nil, errBad("invalid JSON")
	}
	if res.normalize != nil {
		res.normalize(in)
	}
	var cols []string
	for k := range in {
		if _, ok := res.cols[k]; ok {
			cols = append(cols, k)
		}
	}
	sort.Strings(cols)
	vals := make([]any, len(cols))
	for i, c := range cols {
		v, err := convertValue(res.cols[c], in[c])
		if err != nil {
			return nil, nil, errBad(c + " " + err.Error())
		}
		vals[i] = v
	}
	return cols, vals, nil
}

func (s *Server) crudList(w http.ResponseWriter, r *http.Request) error {
	res, err := s.resourceFor(r)
	if err != nil {
		return err
	}
	base := res.listSelect
	if base == "" {
		base = `SELECT t0.* FROM ` + res.table + ` t0`
	}
	var where []string
	var args []any
	if q := trimLen(r.URL.Query().Get("q"), 80); q != "" && len(res.search) > 0 {
		args = append(args, "%"+q+"%")
		var ors []string
		for _, c := range res.search {
			ors = append(ors, fmt.Sprintf("t0.%s ILIKE $%d", c, len(args)))
		}
		where = append(where, "("+strings.Join(ors, " OR ")+")")
	}
	for _, f := range res.filters {
		if v := r.URL.Query().Get("f_" + f); v != "" {
			args = append(args, v)
			where = append(where, fmt.Sprintf("t0.%s::text = $%d", f, len(args)))
		}
	}
	sql := base
	if len(where) > 0 {
		sql += " WHERE " + strings.Join(where, " AND ")
	}
	limit, offset := qInt(r, "limit", 50, 1, 200), qInt(r, "offset", 0, 0, 1_000_000)
	countSQL := `SELECT count(*) FROM (` + sql + `) c`
	var total int
	if err := s.db.QueryRow(r.Context(), countSQL, args...).Scan(&total); err != nil {
		return err
	}
	order := strings.ReplaceAll(", "+res.order, ", ", ", t0.")[2:]
	sql += fmt.Sprintf(" ORDER BY %s LIMIT %d OFFSET %d", order, limit, offset)
	raw, err := listJSON(r.Context(), s.db, sql, args...)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"items": raw, "total": total})
}

func (s *Server) crudGet(w http.ResponseWriter, r *http.Request) error {
	res, err := s.resourceFor(r)
	if err != nil {
		return err
	}
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	raw, err := oneJSON(r.Context(), s.db, `SELECT * FROM `+res.table+` WHERE id=$1`, id)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) crudCreate(w http.ResponseWriter, r *http.Request) error {
	res, err := s.resourceFor(r)
	if err != nil {
		return err
	}
	if res.table == "partners" || res.table == "users" || res.table == "riders" {
		return errBad("partners and users sign up with their mobile number")
	}
	cols, vals, err := readFields(r, res)
	if err != nil {
		return err
	}
	for _, req := range res.required {
		found := false
		for i, c := range cols {
			if c == req && vals[i] != nil && vals[i] != "" {
				found = true
			}
		}
		if !found {
			return errBad(req + " is required")
		}
	}
	ph := make([]string, len(cols))
	for i := range cols {
		ph[i] = fmt.Sprintf("$%d", i+1)
	}
	raw, err := oneJSON(r.Context(), s.db, `INSERT INTO `+res.table+`(`+strings.Join(cols, ",")+`) VALUES(`+strings.Join(ph, ",")+`) RETURNING *`, vals...)
	if err != nil {
		return err
	}
	s.audit(r, principal(r).ID, "create", res.table, 0, map[string]any{"fields": cols})
	return ok(w, raw)
}

func (s *Server) crudUpdate(w http.ResponseWriter, r *http.Request) error {
	res, err := s.resourceFor(r)
	if err != nil {
		return err
	}
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	cols, vals, err := readFields(r, res)
	if err != nil {
		return err
	}
	if len(cols) == 0 {
		return errBad("nothing to update")
	}
	sets := make([]string, len(cols))
	for i, c := range cols {
		sets[i] = fmt.Sprintf("%s=$%d", c, i+1)
	}
	vals = append(vals, id)
	raw, err := oneJSON(r.Context(), s.db, fmt.Sprintf(`UPDATE %s SET %s WHERE id=$%d RETURNING *`, res.table, strings.Join(sets, ","), len(vals)), vals...)
	if err != nil {
		return err
	}
	s.audit(r, principal(r).ID, "update", res.table, id, map[string]any{"fields": cols})
	return ok(w, raw)
}

func (s *Server) crudDelete(w http.ResponseWriter, r *http.Request) error {
	res, err := s.resourceFor(r)
	if err != nil {
		return err
	}
	if res.table == "partners" || res.table == "users" || res.table == "riders" {
		return errBad("block the account instead of deleting it")
	}
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	ct, err := s.db.Exec(r.Context(), `DELETE FROM `+res.table+` WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return errNotFound("not found")
	}
	s.audit(r, principal(r).ID, "delete", res.table, id, nil)
	return ok(w, map[string]any{"ok": true})
}

// splitList accepts ["a","b"] or "a, b\nc" and returns trimmed, de-duplicated, non-empty entries.
func splitList(v any) []string {
	var parts []string
	switch x := v.(type) {
	case string:
		parts = strings.FieldsFunc(x, func(r rune) bool { return r == ',' || r == '\n' || r == '\r' || r == ';' })
	case []any:
		for _, e := range x {
			if s, ok := e.(string); ok {
				parts = append(parts, s)
			}
		}
	}
	seen := map[string]bool{}
	out := []string{}
	for _, p := range parts {
		p = trimLen(strings.TrimSpace(p), 100)
		if p != "" && !seen[p] {
			seen[p] = true
			out = append(out, p)
		}
	}
	return out
}
