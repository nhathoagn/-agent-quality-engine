package main

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"reflect"
	"testing"
	"time"
)

func TestFilter(t *testing.T) {
	for _, tc := range []struct {
		id, query string
		status    int
		want      response
	}{
		{"F01", "", 200, response{Rows: []string{"A", "B"}}},
		{"F02", "?status=0", 200, response{Rows: []string{"A"}}},
		{"F03", "?status=abc", 400, response{Field: "status"}},
	} {
		t.Run(tc.id, func(t *testing.T) {
			w := httptest.NewRecorder()
			filter(list)(w, httptest.NewRequest("GET", "/api"+tc.query, nil))
			var got response
			if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil || w.Code != tc.status || !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("HTTP %d, payload %+v, decode %v", w.Code, got, err)
			}
		})
	}
}

func TestCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	started, stopped := make(chan struct{}), make(chan struct{})
	handler := filter(func(ctx context.Context, status string) ([]string, error) {
		close(started)
		<-ctx.Done()
		return nil, ctx.Err()
	})
	w := httptest.NewRecorder()
	go func() {
		defer close(stopped)
		handler(w, httptest.NewRequest("GET", "/api", nil).WithContext(ctx))
	}()
	select {
	case <-started:
	case <-time.After(time.Second):
		t.Fatal("handler did not start")
	}
	cancel()
	select {
	case <-stopped:
		if w.Body.Len() != 0 {
			t.Fatal("wrote after cancellation")
		}
	case <-time.After(time.Second):
		t.Fatal("handler did not stop")
	}
}
