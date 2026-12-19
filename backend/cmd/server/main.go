package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/mysoko/backend/internal/auth"
	"github.com/mysoko/backend/internal/config"
	"github.com/mysoko/backend/internal/server"
	"github.com/mysoko/backend/internal/store"
)

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))
	cfg, err := config.Load()
	if err != nil {
		slog.Error("config", "err", err)
		os.Exit(1)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	db, err := store.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		slog.Error("db connect", "err", err)
		os.Exit(1)
	}
	defer db.Close()
	if err := store.Migrate(ctx, db); err != nil {
		slog.Error("migrate", "err", err)
		os.Exit(1)
	}
	if err := store.EnsureBase(ctx, db, cfg.AdminEmail, cfg.AdminPassword); err != nil {
		slog.Error("base data", "err", err)
		os.Exit(1)
	}
	if cfg.Seed {
		if err := store.SeedDemo(ctx, db); err != nil {
			slog.Error("seed", "err", err)
			os.Exit(1)
		}
	}

	var sms auth.SMSSender = auth.LogSender{}
	if cfg.SMSProvider == "msg91" {
		sms = auth.MSG91Sender{AuthKey: cfg.MSG91Key, TemplateID: cfg.MSG91Tmpl, Client: &http.Client{Timeout: 10 * time.Second}}
	}

	app := server.New(cfg, db, sms)
	app.StartJobs(ctx)
	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           app.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    1 << 16,
	}
	go func() {
		slog.Info("My Soko API listening", "addr", cfg.Addr, "env", cfg.Env)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("listen", "err", err)
			stop()
		}
	}()
	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	srv.Shutdown(shutdownCtx)
}
