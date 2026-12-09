package main

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type AuthorizeRequest struct {
	OrderID        string `json:"order_id"`
	IdempotencyKey string `json:"idempotency_key"`
	AmountCents    int    `json:"amount_cents"`
	PaymentMethod  string `json:"payment_method"`
}

type PaymentTx struct {
	TxID           string    `json:"tx_id"`
	IdempotencyKey string    `json:"idempotency_key"`
	OrderID        string    `json:"order_id"`
	AmountCents    int       `json:"amount_cents"`
	Currency       string    `json:"currency"`
	EntryType      string    `json:"entry_type"`
	Status         string    `json:"status"`
	PaymentMethod  string    `json:"payment_method"`
	CreatedAt      time.Time `json:"created_at"`
}

func randomTxID(prefix string) string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	return fmt.Sprintf("%s_%s", prefix, hex.EncodeToString(b))
}

func verifyWebhookSignature(payload []byte, headerSig string, secret string) bool {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(payload)
	expected := hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(expected), []byte(headerSig))
}

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	dsn := fmt.Sprintf(
		"postgres://%s:%s@%s:%s/%s?sslmode=%s",
		envOr("POSTGRES_USER", "meridian_app"),
		os.Getenv("POSTGRES_PASSWORD"),
		envOr("POSTGRES_HOST", "postgres"),
		envOr("POSTGRES_PORT", "5432"),
		envOr("POSTGRES_DB", "meridian"),
		envOr("POSTGRES_SSLMODE", "prefer"),
	)

	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		logger.Error("failed to initialize db pool", "error", err)
		os.Exit(1)
	}
	defer pool.Close()

	mux := http.NewServeMux()

	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok", "service": "payments-go"})
	})

	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		if err := pool.Ping(r.Context()); err != nil {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "db_unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "ready"})
	})

	mux.HandleFunc("GET /api/payments", func(w http.ResponseWriter, r *http.Request) {
		rows, err := pool.Query(r.Context(),
			`SELECT tx_id, idempotency_key, order_id, amount_cents, currency, entry_type, status, payment_method, created_at
			 FROM payments.transactions ORDER BY created_at DESC LIMIT 100`)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "ledger query failed"})
			return
		}
		defer rows.Close()
		out := make([]PaymentTx, 0)
		for rows.Next() {
			var tx PaymentTx
			if err := rows.Scan(&tx.TxID, &tx.IdempotencyKey, &tx.OrderID, &tx.AmountCents, &tx.Currency, &tx.EntryType, &tx.Status, &tx.PaymentMethod, &tx.CreatedAt); err == nil {
				out = append(out, tx)
			}
		}
		writeJSON(w, http.StatusOK, out)
	})

	mux.HandleFunc("POST /api/payments/authorize", func(w http.ResponseWriter, r *http.Request) {
		var req AuthorizeRequest
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32<<10)).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid json payload"})
			return
		}
		if req.OrderID == "" || req.IdempotencyKey == "" || req.AmountCents <= 0 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "missing required payment fields"})
			return
		}
		if req.PaymentMethod == "" {
			req.PaymentMethod = "ACH-CORPORATE"
		}

		txID := randomTxID("pay")
		var result PaymentTx
		err := pool.QueryRow(r.Context(),
			`INSERT INTO payments.transactions
			   (tx_id, idempotency_key, order_id, amount_cents, currency, entry_type, status, payment_method)
			 VALUES ($1, $2, $3, $4, 'USD', 'CAPTURE', 'CAPTURED', $5)
			 ON CONFLICT (idempotency_key) DO UPDATE SET idempotency_key = EXCLUDED.idempotency_key
			 RETURNING tx_id, idempotency_key, order_id, amount_cents, currency, entry_type, status, payment_method, created_at`,
			txID, req.IdempotencyKey, req.OrderID, req.AmountCents, req.PaymentMethod,
		).Scan(&result.TxID, &result.IdempotencyKey, &result.OrderID, &result.AmountCents, &result.Currency, &result.EntryType, &result.Status, &result.PaymentMethod, &result.CreatedAt)
		if err != nil {
			logger.Error("payment ledger insert failed", "order_id", req.OrderID, "error", err)
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "payment authorization failed"})
			return
		}
		writeJSON(w, http.StatusCreated, result)
	})

	port := envOr("PORT", "8084")
	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	go func() {
		logger.Info("payments-go started", "port", port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			logger.Error("server error", "error", err)
			os.Exit(1)
		}
	}()

	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
