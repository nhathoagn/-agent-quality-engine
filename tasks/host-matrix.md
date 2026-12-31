# V03 — Ma trận P0 local

## Kiểm lại gói 0.2.0

`npm run test:hosts` từ checkout với npm, tar và ba CLI tin cậy trên PATH. Test đóng gói offline, giải nén riêng từng host và dùng thư mục người dùng tạm. Không nhập prompt, chuyển credential hay in stdout thô. Thiếu host là lỗi kiểm tra, không bỏ qua. Đọc kết quả từng host theo phiên bản ghi trong lần chạy; không suy diễn từ ma trận 0.1.0.

| Host | Điều kiện cần để test này đạt | Chưa chứng minh |
| --- | --- | --- |
| AGY | Validator nhận 4 skill, 1 nhóm hook; danh sách plugin thay đổi khi thêm rồi rút gói | Phiên, pre/post và thực thi guard |
| Claude Code | Validator, initialize nhận skill; probe và history ghi đúng cặp mở/đóng cùng ID phiên; tắt cả hai thì không có ghi mới | Tool, subagent, resume hội thoại |
| OMP | RPC ready với extension tường minh; đối chiếu vòng đời và tắt như Claude | Tự phát hiện package, tool, subagent, resume hội thoại |

`npm run test:install` kiểm ma trận adapter và mykit riêng bằng dữ liệu thử. Không dùng các test này làm số liệu ticket, xác nhận tăng chất lượng, hay thay kiểm tra nâng cấp từ gói cũ. Kiểm chứng guard qua `node --test ../evidence-guard/scripts/hosts.test.mjs` chỉ gọi trực tiếp adapter, không chứng minh host đã tự gọi guard.

## Lịch sử 0.1.0

Phạm vi 31/12/2026: Windows, Node 24.22.3, AQE 0.1.0. Không dùng quota, không gửi prompt và không cài vào cấu hình cá nhân. Phiên bản lấy từ CLI --version. Mã nguồn adapter hoặc payload giả lập không chứng minh sự kiện runtime. Kiểm lại khi thay đổi phiên bản, quyền hoặc cách cài.

| Khả năng | AGY 1.6.5 | Claude Code 2.1.358 | OMP 19.9.1 |
|---|---|---|---|
| CLI phiên bản | native | native | native |
| Điểm nạp dự kiến | plugin.json + hooks.json | .claude-plugin/plugin.json + hooks/hooks.json | package.json → extensions/agent-quality-engine.mjs |
| Validator gói local | 1 nhóm hook, 1 skill; bỏ qua hook Claude | 8 hook, 1 skill; manifest hợp lệ | Chưa kiểm đường package tự khám phá |
| Khám phá trong môi trường tạm | `plugin list` thấy AQE và guard | `--plugin-dir` nhận skill aqe-doctor | Hai extension nạp tường minh `-e` |
| Phiên không prompt | unverified | native: SessionStart và SessionEnd, có ID | native qua `-e`: session_start và session_shutdown, có ID phiên |
| Cài bền vững, phát hiện skill trong phiên | unverified | unverified | unverified |
| Tool pre/post, lỗi thực, ID liên kết | unverified | unverified | unverified |
| Resume hội thoại thật | unverified | Phiên rỗng không được lưu | Phiên rỗng không được lưu |
| Hủy, việc con và dispatch | unverified | unverified | unverified |
| Token, context, model | unverified | unverified | unverified |
| Browser, phê duyệt độc lập, receipt | unverified | unverified | unverified |
| Guard khi gọi adapter với payload thử | CLI AGY PreToolUse | CLI Claude PreToolUse | callback OMP tool_call |
| Host tự gọi guard khi thực thi tool | unverified | unverified | unverified |

### Bằng chứng local ngày 31/12/2026

- `agy plugin validate . --json`: validator đọc `plugin.json` và `hooks.json`. Cảnh báo `hooks/hooks.json` không được AGY nạp: file này dành riêng cho Claude. Guard ban đầu thiếu manifest, sau đó thiếu trigger rule. Kiểm lại bằng `agy plugin validate ../evidence-guard --json`. AGY chỉ có PreToolUse cho `run_command`. `agy plugin list --json` nhận hai thư mục qua junction trong profile tạm, không chứng minh thực thi guard.
- Claude Code: dùng `--plugin-dir` cho AQE và guard, stream-json chỉ gửi control `initialize` rồi EOF, không gửi user message. Exit 0, nhận skill và hai event vòng đời. Thử `--session-id` rồi `--resume` cùng ID: Claude và OMP đều trả exit 1 không có hội thoại để tiếp tục. Không dùng kết quả này để xác nhận resume thành công.
- `evidence-guard/scripts/hosts.test.mjs`: payload giả, Git tạm và receipt thật qua `node --check`; không thực hiện commit hoặc push. `agent-quality-engine/tests/probe.test.mjs`: mô phỏng các event resume và subagent, không chứng minh host gửi các event đó. Không dùng hai bộ test để xác nhận quyền hoặc tự động hóa trên host thật.
- `claude plugin validate . --json`: success, nhận `agent-quality-engine:aqe-doctor` và 8 hook. Không phải kiểm tra phát hành vào directory (còn thiếu README và license cho profile đó).
- OMP với thư mục người dùng và agent tạm, `AQE_PROBE` riêng, stdin rỗng, không credential. Khi không chọn model, host dừng trước session. Với `omp --model=openai/gpt-4o --mode rpc --no-ui --no-session --no-extensions --no-lsp --no-skills --no-rules --only-mcp=aqe-none --offline -e <đường dẫn tuyệt đối tới extensions/agent-quality-engine.mjs>`: exit 0, hai event vòng đời có `hasSessionId=true`. Chỉ chọn tên model để khởi tạo RPC, không gửi yêu cầu suy luận. Không kiểm chứng skill qua RPC này.
- Khi thiếu ID, không ghép phiên; không có dispatch thì chỉ bàn giao thủ công; token thiếu là N/A. Không có đường browser an toàn thì BLOCKED. Cổng P0 còn mở, chưa công bố tương thích runtime đầy đủ.

## P4/P5 — đường kiểm tra demo

| Đường thực thi | AGY | Claude Code | OMP |
|---|---|---|---|
| Go profile và Playwright CLI | CLI thủ công, chưa chứng minh host gọi | CLI thủ công, chưa chứng minh host gọi | CLI local qua shell của phiên phát triển, chưa chứng minh plugin tự chạy |
| Browser native / MCP | unverified | unverified | unverified / không có MCP kết nối |

Đường demo độc lập: `npm run test:go` và `npm run test:browser` chạy từ AQE, Go 1.25.4 windows/amd64, Playwright 1.65.0 với Chromium local. `CGO_ENABLED=0`: không có kết quả race. Chỉ dùng [fixture loopback](../skills/browser/references/compare.md); không mở phiên đăng nhập hoặc suy ra hỗ trợ native.

## Chẩn đoán không cần model

Từ thư mục plugin, chạy riêng từng lệnh:

~~~sh
node cli.mjs doctor
agy plugin validate . --json
claude plugin validate . --json
node --test tests/probe.test.mjs
~~~

Doctor chỉ gọi --version từ PATH tin cậy. Hai validator đọc gói local, không phải cài đặt. Node test dùng payload tổng hợp và API OMP mô phỏng để kiểm tra lọc dữ liệu, không tính vào baseline.

## P1 — Quan sát cục bộ, mặc định tắt

Kiểm tra local: `npm test` gồm 9 ca P0/P1. Hai worktree Git cùng repo và ticket dùng chung task ID nhưng không đọc hoặc ghi chéo run. Với `AQE_RUN` trong profile tạm, Claude Code và OMP thực ghi `session.start` và `session.end` vào history. AGY nhận diện plugin. `tests/host-parity.test.mjs` dùng payload giả cho pre/post của cả ba host. Chưa xác minh thao tác sửa thật trong phiên agent, nên V06 và cổng P1 còn mở.

Chạy CLI từ thư mục dự án cần quan sát, không phải thư mục plugin. Ví dụ PowerShell, với `$aqe` là đường dẫn tuyệt đối đến `agent-quality-engine/cli.mjs`:

```powershell
$run = node $aqe start DEMO-001 | ConvertFrom-Json
$env:AQE_RUN = $run.token
```

Khởi động host đã nạp adapter trong shell này. Không đặt biến toàn máy. Mỗi token chỉ đại diện cho một task và một attempt. Lần đầu là `before`. Đóng host rồi chạy các lệnh sau để chuyển sang lần sau sửa:

```powershell
$attempt = node $aqe attempt $env:AQE_RUN after | ConvertFrom-Json
$env:AQE_RUN = $attempt.token
```

Mở lại host với biến mới. Dùng `retry` khi chạy lại vì hạ tầng hoặc `rework` khi phải sửa sản phẩm. Không tự suy từ số lần gọi tool. Khi kết thúc:

```powershell
node $aqe stop $env:AQE_RUN done
node $aqe history $run.token
Remove-Item Env:AQE_RUN
```

Dùng `cancel` thay `done` khi hủy. Stop đóng toàn bộ run kể cả token cũ. Event trước khi đóng thuộc attempt gốc, không nhập vào lần mới. CLI history trả JSON theo attempt, không phải verdict. Plugin chưa xác minh được trên host nào thì không suy ra bằng chứng thực thi từ dữ liệu giả lập. Không có `AQE_RUN` thì P1 tắt; `AQE_PROBE` của P0 là kênh riêng.

Kho `~/.aqe/runs` tách theo repo, worktree và run. Ngoài Git dùng thư mục thực khi start làm phạm vi. Hệ thống file cần hỗ trợ hard link; thư mục 0700 và file 0600 trên POSIX, Windows dùng ACL tài khoản. Token và mã băm không phải chứng thực danh tính. Không nhập bí mật vào mã ticket. Không lưu tên file, lệnh, prompt, stdout hoặc ID thô. Thiếu ID phiên hoặc tool thì không ghép cặp hay loại trùng theo thời gian. Thiếu phạm vi workspace thì không ghi. Dữ liệu hết hạn sau 30 ngày; `node $aqe prune` dọn run đã hết hạn của worktree hiện tại, không tự chạy nền. Khi kho lỗi, adapter không quyết định quyền tool; kiểm tra stderr và không coi lịch sử thiếu là thành công.

## Probe tùy chọn

Chạy node cli.mjs probe để tạo file JSONL tạm trống và lấy token. Chỉ truyền AQE_PROBE bằng token đó cho tiến trình thử. Không đặt biến môi trường toàn máy. Host và CLI cần cùng thư mục tạm. Khi không có token, không ghi; kết thúc thử thì đóng host, bỏ biến và xóa đúng file tạm được trả về. Mỗi host dùng token mới. File là dữ liệu chẩn đoán tự khai, không phải receipt hoặc nguồn phê duyệt.

Chỉ lưu host, loại event, nhóm tool, có/không có ID phiên/tool/agent, cờ resume khi có nguồn và tín hiệu lỗi boolean hoặc null. Không lưu giá trị ID, lệnh, prompt hay kết quả thô. Payload hook quá 1 MiB bị bỏ qua; ngừng ghi khi file đã đạt 1 MiB. Không có dòng không chứng minh không có hoạt động. Pre hoặc post không tự chứng minh lệnh thành công.

Để hoàn tất cổng P0 khi được phép: dùng môi trường cách ly, nạp từng host có/không probe, kiểm tra danh sách skill, thao tác đọc thành công/thất bại, sửa file thử, việc con, hủy và resume. Xác minh guard riêng không commit/push. Ghi theo từng khả năng phiên bản, cách nạp, lệnh, ngày, kết quả đã lọc và giới hạn; chỉ đổi unverified khi có bằng chứng.
