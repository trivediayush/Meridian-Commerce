# Stage 1: Compile statically linked Go binary
FROM golang:1.23-alpine AS builder
WORKDIR /build
COPY go.mod ./
RUN go mod download
COPY main.go ./
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o /out/payments-go main.go

# Stage 2: Zero-shell Distroless non-root runtime (~12MB attack surface)
FROM gcr.io/distroless/static-debian12:nonroot AS runtime
COPY --from=builder /out/payments-go /payments-go
USER nonroot:nonroot
EXPOSE 8084
ENTRYPOINT ["/payments-go"]
