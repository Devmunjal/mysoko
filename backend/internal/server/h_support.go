package server

import (
	"net/http"
)

// Support tickets work the same for users and partners (opener = caller).

func (s *Server) myTickets(w http.ResponseWriter, r *http.Request) error {
	p := principal(r)
	raw, err := listJSON(r.Context(), s.db, `SELECT t.*, (SELECT body FROM support_messages m WHERE m.ticket_id=t.id ORDER BY m.id DESC LIMIT 1) AS last_message
		FROM support_tickets t WHERE t.opener_type=$1 AND t.opener_id=$2 ORDER BY t.updated_at DESC LIMIT 100`, p.Role, p.ID)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) createTicket(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Subject string `json:"subject"`
		Message string `json:"message"`
		OrderID *int64 `json:"order_id"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	subject, msg := trimLen(in.Subject, 120), trimLen(in.Message, 2000)
	if subject == "" || msg == "" {
		return errBad("subject and message are required")
	}
	p := principal(r)
	ctx := r.Context()
	if in.OrderID != nil {
		col := map[string]string{"user": "user_id", "partner": "partner_id", "rider": "rider_id"}[p.Role]
		var exists bool
		s.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM orders WHERE id=$1 AND `+col+`=$2)`, *in.OrderID, p.ID).Scan(&exists)
		if !exists {
			return errBad("order not found")
		}
	}
	var open int
	s.db.QueryRow(ctx, `SELECT count(*) FROM support_tickets WHERE opener_type=$1 AND opener_id=$2 AND status IN ('open','pending')`, p.Role, p.ID).Scan(&open)
	if open >= 10 {
		return errBad("you have too many open tickets")
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var id int64
	if err := tx.QueryRow(ctx, `INSERT INTO support_tickets(opener_type,opener_id,order_id,subject) VALUES($1,$2,$3,$4) RETURNING id`,
		p.Role, p.ID, in.OrderID, subject).Scan(&id); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO support_messages(ticket_id,sender_type,sender_id,body) VALUES($1,$2,$3,$4)`, id, p.Role, p.ID, msg); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	return s.ticketDetail(w, r, id, true)
}

func (s *Server) myTicket(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	return s.ticketDetail(w, r, id, true)
}

// ticketDetail returns ticket + messages; when scoped, only the opener can read it.
func (s *Server) ticketDetail(w http.ResponseWriter, r *http.Request, id int64, scoped bool) error {
	p := principal(r)
	where := `WHERE t.id=$1`
	args := []any{id}
	if scoped {
		where += ` AND t.opener_type=$2 AND t.opener_id=$3`
		args = append(args, p.Role, p.ID)
	}
	raw, err := oneJSON(r.Context(), s.db, `SELECT t.*,
		CASE WHEN t.opener_type='user' THEN (SELECT json_build_object('name',name,'phone',phone) FROM users WHERE id=t.opener_id)
		     WHEN t.opener_type='rider' THEN (SELECT json_build_object('name',name,'phone',phone) FROM riders WHERE id=t.opener_id)
		     ELSE (SELECT json_build_object('name',business_name,'phone',phone) FROM partners WHERE id=t.opener_id) END AS opener,
		(SELECT COALESCE(json_agg(m ORDER BY m.id),'[]') FROM support_messages m WHERE m.ticket_id=t.id) AS messages
		FROM support_tickets t `+where, args...)
	if err != nil {
		return err
	}
	return ok(w, raw)
}

func (s *Server) postTicketMessage(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Body string `json:"body"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	body := trimLen(in.Body, 2000)
	if body == "" {
		return errBad("message is empty")
	}
	p := principal(r)
	ctx := r.Context()
	var newStatus string
	if p.Role == "admin" {
		newStatus = "pending" // waiting on customer
		ct, err := s.db.Exec(ctx, `UPDATE support_tickets SET status=$2, updated_at=now() WHERE id=$1`, id, newStatus)
		if err != nil {
			return err
		}
		if ct.RowsAffected() == 0 {
			return errNotFound("ticket not found")
		}
	} else {
		ct, err := s.db.Exec(ctx, `UPDATE support_tickets SET status='open', updated_at=now() WHERE id=$1 AND opener_type=$2 AND opener_id=$3 AND status<>'closed'`,
			id, p.Role, p.ID)
		if err != nil {
			return err
		}
		if ct.RowsAffected() == 0 {
			return errNotFound("ticket not found or closed")
		}
	}
	if _, err := s.db.Exec(ctx, `INSERT INTO support_messages(ticket_id,sender_type,sender_id,body) VALUES($1,$2,$3,$4)`, id, p.Role, p.ID, body); err != nil {
		return err
	}
	if p.Role == "admin" {
		s.audit(r, p.ID, "reply", "ticket", id, nil)
		return s.ticketDetail(w, r, id, false)
	}
	return s.ticketDetail(w, r, id, true)
}
