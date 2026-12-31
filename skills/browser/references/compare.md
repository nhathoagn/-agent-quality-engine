# Đối chiếu React → request → Go → UI

[Ba ca demo](../../../tasks/pilot.md) chỉ dùng dữ liệu A/B trong RAM. Không dùng kết quả này để tính baseline thật, duyệt P3 hoặc cấp quyền. Chạy từ thư mục AQE:

```sh
npm ci --prefix tests/filter --ignore-scripts --no-audit --no-fund
npm run test:go
npm run test:browser
```

Bước đầu cần quyền tải gói npm nếu chưa có cache. Chỉ fixture cần React. Các test cần Go cục bộ và Playwright có Chromium đã cài; không tự tải browser. `tests/go-demo.test.mjs` chạy test Go và vet với proxy tắt. `tests/filter.spec.mjs` build vào thư mục tạm rồi khởi động server trên cổng ngẫu nhiên của 127.0.0.1. `tests/filter/main.go` chuyển request qua `filter` → `list` → A/B; `tests/filter/app.js` hiển thị dữ liệu trả về. Không đọc hay ghi DB.

## Giao diện CLI

`node cli.mjs browser-filter` nhận một JSON stdin tối đa 1 MiB. Chỉ chạy kế hoạch do người vận hành duyệt độc lập, không nhận URL hoặc hành động từ trang. Dùng đúng contract màn lọc bên dưới; đây không phải trình duyệt tự do. Ví dụ cấu trúc khi server demo đã được xác nhận ở cổng 4567:

```json
{
  "urls":["http://127.0.0.1:4567/F02","http://127.0.0.1:4567/react.js","http://127.0.0.1:4567/dom.js","http://127.0.0.1:4567/app.js","http://127.0.0.1:4567/api?status=0"],
  "scope":{"role":"guest","build":"demo-v1","dataset":"AB","locale":"en-US","timezoneId":"UTC","viewport":{"width":1024,"height":768}},
  "cases":[{"id":"F02","url":"http://127.0.0.1:4567/F02","endpoints":["http://127.0.0.1:4567/api"],"label":"Results","expected":{"input":{"status":"0"},"status":200,"rows":["A"]}}]
}
```

`urls` liệt kê chính xác mọi GET đã xét an toàn, kể cả query và tài nguyên phụ. `endpoints` chỉ chọn response để quan sát, không mở quyền mạng. Muốn đo request sai thì đường sai cũng phải được duyệt là chỉ đọc từ trước; ngoài phạm vi thì BLOCKED. Không thử legacy nếu chưa duyệt cả hai đích. Chạy mỗi đích trong context mới, không tái sử dụng cookie. Chỉ so các ca có cùng điều kiện và cùng phiên bản oracle.

`main[data-build][data-role][data-dataset]` và các header `X-Build`, `X-Role`, `X-Dataset` phải khớp scope. Locale, múi giờ, viewport lấy từ trình duyệt phát request; không suy ra cấu hình máy chủ. Chờ `[data-ready]`, kiểm heading `Status: …`, danh sách có accessible name bằng `label` hoặc alert tên trường. Query dùng chuỗi như trên mạng; thiếu status là `{}`. Chỉ dùng mã ca không nhạy cảm. Không chép raw body, URL, text trang hoặc ảnh thành báo cáo.

| Finding | Diễn giải |
|---|---|
| STALE / INCOMPLETE | Sai môi trường, build, dữ liệu hoặc thiếu chứng cứ; không quy lỗi sản phẩm |
| FE_REQUEST | Query ra khỏi UI không đúng input |
| API | Query đúng, HTTP status hoặc JSON sai |
| SELECTOR | Không nhận diện được list/alert; kiểm lại selector trước khi quy lỗi |
| FE_RENDER | API đúng nhưng kết quả hoặc bộ lọc hiển thị sai |
| MATCH | Các lớp khớp trong quan sát này, chưa phải PASS độc lập |

`node cli.mjs browser-compare` nhận `{ "before": …, "after": … }` từ hai báo cáo đã lọc của reporter. Không truyền stdout Playwright hoặc trace. Không dùng lần cuối để che lỗi trước đó. Kết quả chẩn đoán nằm ngoài `baseline` tự khai; phê duyệt vẫn theo [QA P3](../../qa/references/case-design.md).
