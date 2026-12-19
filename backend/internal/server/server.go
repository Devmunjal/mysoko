package server

import (
	"crypto/rand"
	"encoding/hex"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/mysoko/backend/internal/auth"
	"github.com/mysoko/backend/internal/config"
	"github.com/mysoko/backend/internal/payments"
)

type Server struct {
	cfg    *config.Config
	db     *pgxpool.Pool
	tokens *auth.Tokens
	sms    auth.SMSSender
	lim    *limiter
	rzp    *payments.Razorpay // nil unless Razorpay keys are configured
}

func New(cfg *config.Config, db *pgxpool.Pool, sms auth.SMSSender) *Server {
	s := &Server{cfg: cfg, db: db, sms: sms, lim: newLimiter(),
		tokens: &auth.Tokens{Secret: cfg.JWTSecret, AccessTTL: cfg.AccessTTL}}
	if cfg.RazorpayKeyID != "" && cfg.RazorpayKeySecret != "" {
		s.rzp = &payments.Razorpay{KeyID: cfg.RazorpayKeyID, KeySecret: cfg.RazorpayKeySecret, WebhookSecret: cfg.RazorpayWebhookSecret,
			HTTP: &http.Client{Timeout: 15 * time.Second}}
	}
	return s
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	H := s.h
	U := func(fn handler) http.HandlerFunc { return s.authed("user", fn) }
	P := func(fn handler) http.HandlerFunc { return s.authed("partner", fn) }
	PD := func(fn handler) http.HandlerFunc { return s.authedX("partner", true, fn) } // also allowed while blocked for unpaid dues
	PA := func(fn handler) http.HandlerFunc { return s.authed("partner", approvedPartner(fn)) }
	R := func(fn handler) http.HandlerFunc { return s.authed("rider", fn) }
	RA := func(fn handler) http.HandlerFunc { return s.authed("rider", approvedRider(fn)) }
	A := func(fn handler) http.HandlerFunc { return s.authed("admin", fn) }
	AO := func(fn handler) http.HandlerFunc { return s.authed("admin", adminRoles(fn, "ops")) }
	AS := func(fn handler) http.HandlerFunc { return s.authed("admin", adminRoles(fn)) } // super only

	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if err := s.db.Ping(r.Context()); err != nil {
			writeJSON(w, 503, map[string]any{"ok": false})
			return
		}
		writeJSON(w, 200, map[string]any{"ok": true})
	})

	// uploaded images (random names, never executable, nosniff set globally)
	fs := http.StripPrefix("/uploads/", http.FileServer(noDirFS{http.Dir(s.cfg.UploadDir)}))
	mux.Handle("GET /uploads/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		fs.ServeHTTP(w, r)
	}))

	// ---- public ----
	mux.HandleFunc("POST /api/v1/auth/otp/send", H(s.otpSend))
	mux.HandleFunc("POST /api/v1/auth/otp/verify", H(s.otpVerify))
	mux.HandleFunc("POST /api/v1/auth/refresh", H(s.refresh))
	mux.HandleFunc("POST /api/v1/admin/auth/login", H(s.adminLogin))
	mux.HandleFunc("GET /api/v1/config/{app}", H(s.getConfig))
	mux.HandleFunc("GET /api/v1/home", H(s.home))
	mux.HandleFunc("GET /api/v1/partners", H(s.listPartners))
	mux.HandleFunc("GET /api/v1/partners/{id}", H(s.getPartner))
	mux.HandleFunc("GET /api/v1/tiffin-plans", H(s.listPlans))
	mux.HandleFunc("GET /api/v1/recipes", H(s.listRecipes))
	mux.HandleFunc("GET /api/v1/recipes/{id}", H(s.getRecipe))
	mux.HandleFunc("GET /api/v1/stories", H(s.listStories))
	mux.HandleFunc("GET /api/v1/categories", H(s.listCategories))
	mux.HandleFunc("GET /api/v1/offers", H(s.listOffers))
	mux.HandleFunc("GET /api/v1/payments/return", s.paymentReturn)
	mux.HandleFunc("POST /api/v1/payments/razorpay/webhook", s.razorpayWebhook)
	if s.cfg.PaymentsMock && !s.cfg.IsProd() {
		mux.HandleFunc("GET /api/v1/payments/mock/{id}", s.mockCheckout)
		mux.HandleFunc("POST /api/v1/payments/mock/{id}", s.mockCheckout)
	}

	// ---- user app ----
	mux.HandleFunc("POST /api/v1/user/logout", U(s.logout))
	mux.HandleFunc("GET /api/v1/user/me", U(s.userMe))
	mux.HandleFunc("PUT /api/v1/user/me", U(s.userUpdateMe))
	mux.HandleFunc("GET /api/v1/user/addresses", U(s.listAddresses))
	mux.HandleFunc("POST /api/v1/user/addresses", U(s.addAddress))
	mux.HandleFunc("DELETE /api/v1/user/addresses/{id}", U(s.deleteAddress))
	mux.HandleFunc("POST /api/v1/user/coupons/validate", U(s.validateCoupon))
	mux.HandleFunc("POST /api/v1/user/orders", U(s.createOrder))
	mux.HandleFunc("GET /api/v1/user/orders", U(s.userOrders))
	mux.HandleFunc("GET /api/v1/user/orders/{id}", U(s.userOrder))
	mux.HandleFunc("POST /api/v1/user/orders/{id}/cancel", U(s.userCancelOrder))
	mux.HandleFunc("GET /api/v1/user/payments/{id}", U(s.paymentStatus))
	mux.HandleFunc("POST /api/v1/user/subscriptions", U(s.createSubscription))
	mux.HandleFunc("GET /api/v1/user/subscriptions", U(s.userSubscriptions))
	mux.HandleFunc("POST /api/v1/user/subscriptions/{id}/{action}", U(s.subscriptionAction))
	mux.HandleFunc("GET /api/v1/user/subscriptions/{id}/cancel-preview", U(s.subscriptionCancelPreview))
	mux.HandleFunc("PUT /api/v1/user/subscriptions/{id}/address", U(s.subscriptionAddress))
	mux.HandleFunc("GET /api/v1/user/offers", U(s.userOffers))
	mux.HandleFunc("GET /api/v1/user/referral", U(s.userReferral))
	mux.HandleFunc("POST /api/v1/user/referral/apply", U(s.userApplyReferral))
	mux.HandleFunc("GET /api/v1/user/support/tickets", U(s.myTickets))
	mux.HandleFunc("POST /api/v1/user/support/tickets", U(s.createTicket))
	mux.HandleFunc("GET /api/v1/user/support/tickets/{id}", U(s.myTicket))
	mux.HandleFunc("POST /api/v1/user/support/tickets/{id}/messages", U(s.postTicketMessage))

	// ---- partner app / website ----
	mux.HandleFunc("POST /api/v1/partner/logout", PD(s.logout))
	mux.HandleFunc("GET /api/v1/partner/me", PD(s.partnerMe))
	mux.HandleFunc("POST /api/v1/partner/billing/pay", PD(s.partnerPayFee))
	mux.HandleFunc("GET /api/v1/partner/payments/{id}", PD(s.paymentStatus))
	mux.HandleFunc("PUT /api/v1/partner/me", P(s.partnerUpdateMe))
	mux.HandleFunc("GET /api/v1/partner/billing", PD(s.partnerBilling))
	mux.HandleFunc("GET /api/v1/partner/plan", PD(s.partnerPlan))
	mux.HandleFunc("POST /api/v1/partner/plan", PD(s.partnerSwitchPlan))
	mux.HandleFunc("POST /api/v1/partner/uploads", P(s.upload))
	mux.HandleFunc("GET /api/v1/partner/support/tickets", P(s.myTickets))
	mux.HandleFunc("POST /api/v1/partner/support/tickets", P(s.createTicket))
	mux.HandleFunc("GET /api/v1/partner/support/tickets/{id}", P(s.myTicket))
	mux.HandleFunc("POST /api/v1/partner/support/tickets/{id}/messages", P(s.postTicketMessage))
	mux.HandleFunc("PATCH /api/v1/partner/open", PA(s.partnerSetOpen))
	mux.HandleFunc("GET /api/v1/partner/stats", PA(s.partnerStats))
	mux.HandleFunc("GET /api/v1/partner/menu", PA(s.partnerMenu))
	mux.HandleFunc("POST /api/v1/partner/menu", PA(s.partnerAddMenu))
	mux.HandleFunc("PUT /api/v1/partner/menu/{id}", PA(s.partnerUpdateMenu))
	mux.HandleFunc("PATCH /api/v1/partner/menu/{id}", PA(s.partnerToggleMenu))
	mux.HandleFunc("DELETE /api/v1/partner/menu/{id}", PA(s.partnerDeleteMenu))
	mux.HandleFunc("GET /api/v1/partner/plans", PA(s.partnerPlans))
	mux.HandleFunc("POST /api/v1/partner/plans", PA(s.partnerSavePlan))
	mux.HandleFunc("PUT /api/v1/partner/plans/{id}", PA(s.partnerSavePlan))
	mux.HandleFunc("GET /api/v1/partner/orders", PA(s.partnerOrders))
	mux.HandleFunc("GET /api/v1/partner/orders/{id}", PA(s.partnerOrder))
	mux.HandleFunc("POST /api/v1/partner/orders/{id}/status", PA(s.partnerOrderStatus))
	mux.HandleFunc("POST /api/v1/partner/orders/{id}/location", PA(s.partnerOrderLocation))
	mux.HandleFunc("GET /api/v1/partner/subscriptions/today", PA(s.partnerTodayTiffins))
	mux.HandleFunc("POST /api/v1/partner/subscriptions/{id}/deliver", PA(s.partnerMarkTiffin))
	mux.HandleFunc("POST /api/v1/partner/tiffin/batches", PA(s.partnerCallRider))
	mux.HandleFunc("POST /api/v1/partner/tiffin/close", PA(s.partnerCloseSlot))

	// ---- rider (delivery partner) app ----
	mux.HandleFunc("POST /api/v1/rider/logout", R(s.logout))
	mux.HandleFunc("GET /api/v1/rider/me", R(s.riderMe))
	mux.HandleFunc("PUT /api/v1/rider/me", R(s.riderUpdateMe))
	mux.HandleFunc("POST /api/v1/rider/uploads", R(s.upload))
	mux.HandleFunc("GET /api/v1/rider/support/tickets", R(s.myTickets))
	mux.HandleFunc("POST /api/v1/rider/support/tickets", R(s.createTicket))
	mux.HandleFunc("GET /api/v1/rider/support/tickets/{id}", R(s.myTicket))
	mux.HandleFunc("POST /api/v1/rider/support/tickets/{id}/messages", R(s.postTicketMessage))
	mux.HandleFunc("POST /api/v1/rider/online", RA(s.riderSetOnline))
	mux.HandleFunc("POST /api/v1/rider/location", RA(s.riderLocation))
	mux.HandleFunc("GET /api/v1/rider/orders/available", RA(s.riderAvailable))
	mux.HandleFunc("GET /api/v1/rider/orders", RA(s.riderOrders))
	mux.HandleFunc("POST /api/v1/rider/orders/{id}/{action}", RA(s.riderOrderAction))
	mux.HandleFunc("GET /api/v1/rider/earnings", RA(s.riderEarnings))
	mux.HandleFunc("GET /api/v1/rider/tiffin/available", RA(s.riderTiffinAvailable))
	mux.HandleFunc("GET /api/v1/rider/tiffin/batches", RA(s.riderTiffinBatches))
	mux.HandleFunc("GET /api/v1/rider/tiffin/batches/{id}", RA(s.riderTiffinBatch))
	mux.HandleFunc("POST /api/v1/rider/tiffin/batches/{id}/{action}", RA(s.riderTiffinBatchAction))
	mux.HandleFunc("POST /api/v1/rider/tiffin/drops/{id}/{action}", RA(s.riderTiffinDrop))

	// ---- admin panel ----
	mux.HandleFunc("POST /api/v1/admin/logout", A(s.logout))
	mux.HandleFunc("GET /api/v1/admin/me", A(s.adminMe))
	mux.HandleFunc("GET /api/v1/admin/dashboard", A(s.adminDashboard))
	mux.HandleFunc("POST /api/v1/admin/uploads", AO(s.upload))
	mux.HandleFunc("GET /api/v1/admin/r/{resource}", A(s.crudList))
	mux.HandleFunc("GET /api/v1/admin/r/{resource}/{id}", A(s.crudGet))
	mux.HandleFunc("POST /api/v1/admin/r/{resource}", AO(s.crudCreate))
	mux.HandleFunc("PUT /api/v1/admin/r/{resource}/{id}", AO(s.crudUpdate))
	mux.HandleFunc("DELETE /api/v1/admin/r/{resource}/{id}", AO(s.crudDelete))
	mux.HandleFunc("GET /api/v1/admin/users/{id}", A(s.adminUserDetail))
	mux.HandleFunc("GET /api/v1/admin/partners/{id}", A(s.adminPartnerDetail))
	mux.HandleFunc("POST /api/v1/admin/{kind}/{id}/{action}", AO(s.adminAccountAction))
	mux.HandleFunc("GET /api/v1/admin/orders", A(s.adminOrders))
	mux.HandleFunc("GET /api/v1/admin/orders/{id}", A(s.adminOrder))
	mux.HandleFunc("POST /api/v1/admin/orders/{id}/status", AO(s.adminOrderStatus))
	mux.HandleFunc("GET /api/v1/admin/subscriptions", A(s.adminSubscriptions))
	mux.HandleFunc("GET /api/v1/admin/config/{app}", A(s.adminGetConfig))
	mux.HandleFunc("PUT /api/v1/admin/config/{app}", AS(s.adminPutConfig))
	mux.HandleFunc("GET /api/v1/admin/recipes/{id}", A(s.adminRecipe))
	mux.HandleFunc("PUT /api/v1/admin/recipes/{id}/ingredients", AO(s.adminSetIngredients))
	mux.HandleFunc("GET /api/v1/admin/tickets", A(s.adminTickets))
	mux.HandleFunc("GET /api/v1/admin/tickets/{id}", A(s.adminTicket))
	mux.HandleFunc("POST /api/v1/admin/tickets/{id}/messages", A(s.postTicketMessage))
	mux.HandleFunc("POST /api/v1/admin/tickets/{id}/status", A(s.adminTicketStatus))
	mux.HandleFunc("GET /api/v1/admin/admins", AS(s.adminList))
	mux.HandleFunc("POST /api/v1/admin/admins", AS(s.adminCreate))
	mux.HandleFunc("PUT /api/v1/admin/admins/{id}", AS(s.adminUpdate))
	mux.HandleFunc("GET /api/v1/admin/audit", AS(s.auditLogs))
	mux.HandleFunc("GET /api/v1/admin/billing", A(s.adminBilling))
	mux.HandleFunc("GET /api/v1/admin/commissions", A(s.adminCommissions))
	mux.HandleFunc("GET /api/v1/admin/riders/live", A(s.adminRidersLive))
	mux.HandleFunc("GET /api/v1/admin/riders/{id}", A(s.adminRiderDetail))
	mux.HandleFunc("POST /api/v1/admin/riders/{id}/settlements", AO(s.adminRiderSettlement))
	mux.HandleFunc("POST /api/v1/admin/orders/{id}/assign", AO(s.adminAssignRider))
	mux.HandleFunc("POST /api/v1/admin/partners/{id}/plan", AO(s.adminSwitchPlan))
	mux.HandleFunc("GET /api/v1/admin/payments", A(s.adminPayments))
	mux.HandleFunc("GET /api/v1/admin/refunds", A(s.adminRefunds))
	mux.HandleFunc("POST /api/v1/admin/refunds/{id}/{action}", AO(s.adminRefundAction))
	mux.HandleFunc("GET /api/v1/admin/tiffin/batches", A(s.adminTiffinBatches))
	mux.HandleFunc("POST /api/v1/admin/tiffin/batches/{id}/assign", AO(s.adminAssignBatch))
	mux.HandleFunc("POST /api/v1/admin/billing/run", AO(s.adminRunAutoBlock))
	mux.HandleFunc("GET /api/v1/admin/partners/{id}/payments", A(s.adminPartnerPayments))
	mux.HandleFunc("POST /api/v1/admin/partners/{id}/payments", AO(s.adminRecordPayment))

	var h http.Handler = mux
	h = s.rateLimit(h)
	h = s.cors(h)
	h = s.securityHeaders(h)
	h = s.recoverer(h)
	h = s.logging(h)
	return h
}

// noDirFS disables directory listings.
type noDirFS struct{ fs http.FileSystem }

func (n noDirFS) Open(name string) (http.File, error) {
	f, err := n.fs.Open(name)
	if err != nil {
		return nil, err
	}
	if st, err := f.Stat(); err == nil && st.IsDir() {
		f.Close()
		return nil, os.ErrNotExist
	}
	return f, nil
}

var allowedImages = map[string]string{"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif"}

// POST multipart "file" → {url}. Type is detected from bytes, not trusted from the client.
func (s *Server) upload(w http.ResponseWriter, r *http.Request) error {
	r.Body = http.MaxBytesReader(w, r.Body, s.cfg.MaxUploadBytes+(64<<10))
	if err := r.ParseMultipartForm(s.cfg.MaxUploadBytes); err != nil {
		return errBad("file too large or invalid upload")
	}
	file, _, err := r.FormFile("file")
	if err != nil {
		return errBad("file is required")
	}
	defer file.Close()
	head := make([]byte, 512)
	n, _ := file.Read(head)
	ext, allowed := allowedImages[http.DetectContentType(head[:n])]
	if !allowed {
		return errBad("only JPG, PNG, WEBP or GIF images are allowed")
	}
	if _, err := file.Seek(0, 0); err != nil {
		return err
	}
	b := make([]byte, 16)
	rand.Read(b)
	name := hex.EncodeToString(b) + ext
	if err := os.MkdirAll(s.cfg.UploadDir, 0o755); err != nil {
		return err
	}
	out, err := os.OpenFile(filepath.Join(s.cfg.UploadDir, name), os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0o644)
	if err != nil {
		return err
	}
	defer out.Close()
	buf := make([]byte, 32<<10)
	for {
		k, rerr := file.Read(buf)
		if k > 0 {
			if _, werr := out.Write(buf[:k]); werr != nil {
				return werr
			}
		}
		if rerr != nil {
			break
		}
	}
	return ok(w, map[string]any{"url": s.cfg.PublicBaseURL + "/uploads/" + name})
}
