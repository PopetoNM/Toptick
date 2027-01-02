package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

// Keep the temporary asset URL in memory only. Revisit the release link on
// retry so interrupted connections can outlive a GitHub redirect.
type download struct {
	r             release
	out           *transfer
	url           string
	chunk         int64
	idle, backoff time.Duration
}

func (d *download) until(ctx context.Context, end int64) error {
	const retries = 6
	for d.out.done < end {
		limit := min(d.out.done+d.chunk, end)
		for attempt := 0; ; attempt++ {
			if err := ctx.Err(); err != nil {
				return err
			}
			retry, err := d.request(ctx, limit, end)
			if err == nil {
				break
			}
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if !retry || attempt == retries {
				return err
			}
			d.url = ""
			// A 200 fallback may have streamed beyond this chunk.
			if d.out.done >= limit {
				limit = min(d.out.done+d.chunk, end)
			}
			d.out.percent = -1
			d.out.show(fmt.Sprintf("Connection interrupted · resuming at %d%% (%d/%d)", 100*d.out.done/d.out.total, attempt+1, retries))
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(d.backoff << min(attempt, 4)):
			}
		}
	}
	return nil
}

var interrupted = errors.New("Download interrupted. Reopen Toptick Portable to resume where it stopped.")

func (d *download) request(ctx context.Context, limit, end int64) (bool, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	timer := time.AfterFunc(d.idle, cancel)
	defer timer.Stop()
	start := d.out.done
	url := d.url
	if url == "" {
		url = repo + d.r.Version + "/" + zipName
	}
	req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return false, invalid
	}
	req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", start, limit-1))
	req.Header.Set("Accept-Encoding", "identity")
	res, err := client.Do(req)
	if err != nil {
		return !errors.Is(err, invalid), interrupted
	}
	defer res.Body.Close()
	var skip int64
	switch code := res.StatusCode; code {
	case 206:
		if res.Header.Get("Content-Range") != fmt.Sprintf("bytes %d-%d/%d", start, limit-1, d.r.Size) ||
			(res.ContentLength >= 0 && res.ContentLength != limit-start) {
			return false, invalid
		}
	case 200:
		// Some proxies ignore Range. Only accept an explicitly full response.
		// Never append the beginning of a file at a nonzero offset.
		if res.ContentLength != d.r.Size || res.Header.Get("Content-Range") != "" {
			return false, invalid
		}
		skip = start
		limit = end
	default:
		return code == 403 || code == 408 || code == 429 || code >= 500 || d.url != "", fmt.Errorf("GitHub download returned HTTP %d. Reopen Toptick Portable to resume.", code)
	}
	if res.Request != nil && allowed(res.Request, nil) == nil {
		d.url = res.Request.URL.String()
	}
	buf := make([]byte, 64*1024)
	for d.out.done < limit {
		n, readErr := res.Body.Read(buf[:min(int64(len(buf)), skip+limit-d.out.done)])
		if n > 0 {
			timer.Reset(d.idle)
			discard := min(int64(n), skip)
			skip -= discard
			if int64(n) > discard {
				count, e := d.out.Write(buf[discard:n])
				if e != nil {
					return false, e
				}
				if count != n-int(discard) {
					return false, io.ErrShortWrite
				}
			}
		}
		if readErr != nil && d.out.done < limit {
			return true, interrupted
		}
		if ctx.Err() != nil && d.out.done < limit {
			return true, interrupted
		}
	}
	return false, nil
}
