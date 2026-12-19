package server

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type apiError struct {
	Status  int
	Message string
}

func (e *apiError) Error() string { return e.Message }

func errBad(msg string) error       { return &apiError{http.StatusBadRequest, msg} }
func errNotFound(msg string) error  { return &apiError{http.StatusNotFound, msg} }
func errForbidden(msg string) error { return &apiError{http.StatusForbidden, msg} }
func errConflict(msg string) error  { return &apiError{http.StatusConflict, msg} }
func errUnauth(msg string) error    { return &apiError{http.StatusUnauthorized, msg} }
func errTooMany(msg string) error   { return &apiError{http.StatusTooManyRequests, msg} }

// handler is our handler signature: return an error and it is rendered as JSON.
type handler func(w http.ResponseWriter, r *http.Request) error

func (s *Server) h(fn handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if err := fn(w, r); err != nil {
			s.renderErr(w, r, err)
		}
	}
}

func (s *Server) renderErr(w http.ResponseWriter, r *http.Request, err error) {
	var ae *apiError
	if errors.As(err, &ae) {
		writeJSON(w, ae.Status, map[string]any{"error": ae.Message})
		return
	}
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "not found"})
		return
	}
	var pe *pgconn.PgError
	if errors.As(err, &pe) {
		switch pe.Code {
		case "23505":
			writeJSON(w, http.StatusConflict, map[string]any{"error": "already exists"})
			return
		case "23503":
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "referenced record does not exist"})
			return
		case "23514", "22P02", "22003":
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid value"})
			return
		}
	}
	slog.Error("request failed", "path", r.URL.Path, "err", err)
	writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "something went wrong"})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if raw, ok := v.(json.RawMessage); ok {
		w.Write(raw)
		return
	}
	json.NewEncoder(w).Encode(v)
}

func ok(w http.ResponseWriter, v any) error { writeJSON(w, http.StatusOK, v); return nil }

// decode reads a JSON body strictly (unknown fields rejected, 1MB cap).
func decode(r *http.Request, v any) error {
	dec := json.NewDecoder(io.LimitReader(r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return errBad("invalid request body: " + err.Error())
	}
	return nil
}

func pathID(r *http.Request, name string) (int64, error) {
	id, err := strconv.ParseInt(r.PathValue(name), 10, 64)
	if err != nil || id <= 0 {
		return 0, errBad("invalid " + name)
	}
	return id, nil
}

func qInt(r *http.Request, k string, def, min, max int) int {
	v, err := strconv.Atoi(r.URL.Query().Get(k))
	if err != nil {
		return def
	}
	if v < min {
		return min
	}
	if v > max {
		return max
	}
	return v
}

type querier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// qJSON runs a query whose single column is JSON and returns it raw.
func qJSON(ctx context.Context, db querier, sql string, args ...any) (json.RawMessage, error) {
	var raw []byte
	if err := db.QueryRow(ctx, sql, args...).Scan(&raw); err != nil {
		return nil, err
	}
	if raw == nil {
		return json.RawMessage("null"), nil
	}
	return json.RawMessage(raw), nil
}

// listJSON wraps an inner SELECT into a JSON array.
func listJSON(ctx context.Context, db querier, inner string, args ...any) (json.RawMessage, error) {
	return qJSON(ctx, db, `WITH t AS (`+inner+`) SELECT COALESCE(json_agg(t), '[]'::json) FROM t`, args...)
}

// oneJSON wraps an inner SELECT returning one row into a JSON object (404 if none).
func oneJSON(ctx context.Context, db querier, inner string, args ...any) (json.RawMessage, error) {
	raw, err := qJSON(ctx, db, `WITH t AS (`+inner+`) SELECT row_to_json(t) FROM t`, args...)
	if err != nil {
		return nil, err
	}
	return raw, nil
}

func clientIP(r *http.Request) string {
	// Only trust X-Forwarded-For when explicitly behind our own proxy (TRUST_PROXY=true).
	if trustProxy {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			return strings.TrimSpace(strings.Split(xff, ",")[0])
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func trimLen(s string, max int) string {
	s = strings.TrimSpace(s)
	if len([]rune(s)) > max {
		return string([]rune(s)[:max])
	}
	return s
}
