# Agent Quality Engine 0.2.0 — local preview

Node ≥18 cho CLI cơ bản, không cần cài dependency. Quan sát trình duyệt cần Node ≥20 và Playwright. Gói private, không publish; không tự điều phối host, thay guard hoặc cấp quyền. Chạy thử trên repo demo không chứa dữ liệu thật. [Ma trận host](tasks/host-matrix.md) phân biệt kiểm tra local với bằng chứng lịch sử.

## Cài sạch

Từ checkout AQE tin cậy, dùng thư mục đích **mới, trống** ngoài dự án. Với PowerShell:

```powershell
$out = Join-Path $env:TEMP ('aqe-' + [guid]::NewGuid())
New-Item -ItemType Directory $out | Out-Null
npm pack --offline --ignore-scripts --pack-destination $out
if ($LASTEXITCODE) { throw 'Pack failed' }
tar -xzf "$out/agent-quality-engine-0.2.0.tgz" -C $out
if ($LASTEXITCODE) { throw 'Extract failed' }
$plugin = Join-Path $out package
$aqe = Join-Path $plugin cli.mjs
node $aqe doctor
```

Chọn **một** cách nạp mỗi thành phần, trong profile thử nghiệm. CLI độc lập không cần mykit. Không ghi đè thư mục có sẵn, không thêm quyền để bỏ qua lỗi. Chỉ nạp mã đã kiểm tra.

| Host | Nạp trực tiếp | Khi có mykit |
| --- | --- | --- |
| AGY | `agy plugin validate $plugin --json`, đặt bản giải nén trong `plugins/agent-quality-engine` của profile AGY thử, `agy plugin list --json`. `hooks/hooks.json` dành cho Claude, AGY dùng `hooks.json`. | Sync kit local để quản lý `kit-agent-quality-engine`, không tạo bản thứ hai. |
| Claude Code | `claude plugin validate $plugin --json`, khởi động với `--plugin-dir $plugin`. | Sync skill không cài hook. Tránh nạp skill lần hai: dùng plugin trực tiếp với kit tắt nếu cần hook. |
| OMP | Thêm `-e "$plugin/extensions/agent-quality-engine.mjs" --skill "$plugin/skills"` khi khởi động. | Không suy từ cấu hình Pi sang OMP. Nạp tường minh, không đăng ký extension hai lần. |

mykit tùy chọn: đặt AQE cạnh `my-hasness` trong `../-agent-quality-engine` hoặc `../agent-quality-engine` (ưu tiên tên có dấu `-` đầu). Chạy `mykit enable agent-quality-engine`. Trước khi đăng ký, đặt `{"enabled":true,"maxReworks":1}` trong `.aqe.json` ở Git root đã duyệt. Không để file untracked. `mykit aqe` trả `READY` khi bật, `OFF` khi tắt. Gặp xung đột thì dừng. Dùng `mykit disable agent-quality-engine` để gỡ liên kết do mykit quản lý.

### Tự kiểm khi làm một mình

Sau `stop TOKEN done`, dùng token của attempt cuối trong cùng worktree. Không cần registry cho run chưa ký. Chọn một trong hai cách:

```sh
mykit aqe qa-solo "$TOKEN" md "$TICKET"
node "$AQE" qa-solo "$TOKEN" json "$TICKET"
```

Xem `solo.result`, `solo.failed`, `solo.unresolved` và `solo.action`. `PASS` chỉ là kết quả tự kiểm. Solo không ghi chữ ký, không đổi `verdict`, không cho phép commit. Exit 0 chỉ cho biết đã xuất báo cáo. Xem [quy trình và các trạng thái](docs/features/qa-ticket.md#tự-kiểm-solo).

## QA và trình duyệt từ gói đã giải nén

- [Nháp, xác nhận và so sánh ticket](docs/features/qa-ticket.md): `qa-draft`, `qa-confirm`, `qa-report` và `qa-compare`. Không tự xác nhận bản nháp. So sánh hai báo cáo không thay thế phê duyệt.
- [Cấu hình màn và kiểm tra build](docs/features/aqe-collection.md): `browser-plan` kiểm cấu hình mà không mở trình duyệt. `browser-preflight` và `browser-filter --preflight` cần Chromium và plan local đã duyệt.

Nếu được phép tải dependency, đứng trong thư mục `package` **mới giải nén**, ngoài worktree đích, rồi chạy:

```sh
npm install --include=dev --ignore-scripts --no-audit --no-fund
npm run setup:chromium
```

Đặt `PLAYWRIGHT_BROWSERS_PATH` vào thư mục riêng nếu cần cô lập cache; dùng cùng biến khi chạy AQE. Trở về worktree đích trước khi đăng ký. Không dùng `setup:browser` trong gói `.tgz`: lệnh đó dành cho checkout mã nguồn có cả `tests/filter` và cài thêm fixture React. Từ checkout, dùng `npm ci` rồi `npm run setup:browser`.

## Bật, tắt và chẩn đoán

Chuyển sang root dự án được phép, giữ `$aqe` tuyệt đối. `doctor` chỉ cho biết phiên bản trên PATH. Thiếu host, sự kiện, quyền hoặc bằng chứng thì ghi chưa kiểm chứng. Không coi hook là guard.

- [Probe và quan sát](tasks/host-matrix.md): `AQE_PROBE` và `AQE_RUN` độc lập, chỉ truyền token cho phiên thử. Dừng run bằng `stop TOKEN done` hoặc `cancel` thay `done`. Đóng host và bỏ từng biến trong shell để tắt từng kênh; không đặt toàn máy.
- [Baseline](tasks/baseline.md), QA và [profile](skills/backend/references/profiles.md) chỉ dùng theo lệnh. Ví dụ `node $aqe profile app/Http/Controllers/Items.php`. `laravel-profile` nhận diện PHPUnit/Pest, không chạy framework. Bỏ lệnh khi không cần. Không truyền dữ liệu khách hàng vào CLI.
- [Điều phối](tasks/orchestration.md) chỉ cho demo. `{"enabled":false}` trong `.aqe.json` chặn cấp việc, vẫn cho hủy. Không có file không có nghĩa CLI bị vô hiệu. Không gọi browser nếu thiếu quyền hoặc bộ lọc an toàn.
- [Pilot](tasks/pilot-results.md) chỉ cho demo có chữ ký. Dùng `rollback` có phê duyệt và mở phiên sạch; không xóa ledger. Tắt kit không tự hủy phiên hay thu hồi context đã đọc.

## Nâng cấp và khôi phục

1. Ghi nhận version, nguồn nạp, config, quyền, plugin người dùng và lịch sử `node $aqe history TOKEN`. Hủy việc đang chạy, đóng host và bỏ biến phiên. Không prune. Giữ nguyên `~/.aqe/runs` và bản cũ ngoài cây đang nạp.
2. Giải nén sang vị trí mới. So ba manifest, xác minh đường nạp và chọn bản mới. Với mykit tắt kit và sync trước khi đổi thư mục nguồn, sau đó bật lại và sync. Không chép đè trực tiếp. Chạy `doctor`, đọc lại history và thử một task demo. Kiểm tra chỉ một bản hook, quyền và plugin khác không đổi.
3. Nếu sai khác, dừng cấp việc, đóng host, bỏ đường nạp mới hoặc tắt kit và sync, trỏ lại đúng bản đã lưu, trả cấu hình cũ và kiểm lại lịch sử. Giữ dữ liệu mới riêng nếu bản cũ không đọc được; không sửa schema, không ghi đè kho lịch sử.

Từ checkout: `npm run test:profiles` cần PHP CLI tin cậy, `npm run test:install` cần npm và tar. Test cài đặt dùng kho tạm, payload adapter và API OMP mô phỏng; nhánh mykit cần checkout bên cạnh. Đây là kiểm tra tương thích dữ liệu quan sát P1 và thay cây gói cùng phiên bản, không chứng minh nâng cấp từ binary cũ, tự khám phá plugin, phiên agent, resume hay guard thật. [Điều kiện phát hành](tasks/todo.md#p8--mở-rộng-sau-khi-có-bằng-chứng) vẫn áp dụng.
