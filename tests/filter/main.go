package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net"
	"net/http"
	"time"
)

type response struct {
	Rows  []string `json:"rows,omitempty"`
	Field string   `json:"field,omitempty"`
}

func list(ctx context.Context, status string) ([]string, error) {
	var rows []string
	for i, name := range []string{"A", "B"} {
		if status == "" || status == fmt.Sprint(i) {
			rows = append(rows, name)
		}
	}
	return rows, ctx.Err()
}

func filter(load func(context.Context, string) ([]string, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Build", "demo-v1")
		w.Header().Set("X-Role", "guest")
		w.Header().Set("X-Dataset", "AB")
		q := r.URL.Query()
		status := q.Get("status")
		if q.Has("status") && (len(q["status"]) != 1 || status != "0" && status != "1") {
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(response{Field: "status"})
			return
		}
		rows, err := load(r.Context(), status)
		if err != nil {
			if r.Context().Err() == nil {
				http.Error(w, "load failed", http.StatusInternalServerError)
			}
			return
		}
		json.NewEncoder(w).Encode(response{Rows: rows})
	}
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/api", filter(list))
	mux.HandleFunc("/wrong", filter(func(ctx context.Context, _ string) ([]string, error) {
		return list(ctx, "")
	}))
	assets := map[string]string{
		"/react.js": "node_modules/react/umd/react.production.min.js",
		"/dom.js":   "node_modules/react-dom/umd/react-dom.production.min.js",
		"/app.js":   "app.js",
	}
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if path, ok := assets[r.URL.Path]; ok {
			http.ServeFile(w, r, path)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		fmt.Fprint(w, `<!doctype html><html lang="en"><title>Filter demo</title><link rel="icon" href="data:,"><body><div id="root"></div><script src="/react.js"></script><script src="/dom.js"></script><script src="/app.js"></script></body></html>`)
	})
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println("http://" + listener.Addr().String())
	server := http.Server{Handler: mux, ReadHeaderTimeout: 3 * time.Second}
	log.Fatal(server.Serve(listener))
}
