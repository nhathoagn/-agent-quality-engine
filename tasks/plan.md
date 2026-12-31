# Agent Quality Engine — Kế hoạch triển khai V2.1

Trạng thái: đề xuất để duyệt, chưa triển khai. V2.1 bổ sung Antigravity (AGY) cùng Claude Code và OMP từ P0. Ba host là mục tiêu hỗ trợ, chưa phải chứng nhận tương thích. [Checklist, phụ thuộc và đối chiếu V1](todo.md). Các đường dẫn tính từ workspace chứa các repo ngang hàng.

## Quyết định cần chứng minh

Với cùng loại việc và mức rủi ro, thay đổi nào giúp developer bàn giao đúng nghiệp vụ với ít công sửa và kiểm tra lại hơn? Đo quy trình đang dùng trước khi thêm agent. Nếu không xác định được vấn đề đáng giải quyết, dừng ở báo cáo quan sát. Không coi số agent, số skill hay số test tăng là kết quả tốt hơn.

Pilot: một lỗi lọc danh sách React + Go trên ứng dụng local được phép. QA lấy kỳ vọng cho ba đầu vào bỏ trống, `0` và sai kiểu từ yêu cầu đã duyệt. So riêng request, dữ liệu API và UI. HTTP 200 không chứng minh bộ lọc đúng. Chưa có ticket thật thì dùng ứng dụng mẫu để kiểm công cụ, gắn nhãn demo và loại khỏi baseline. Một ticket chỉ chứng minh đường chạy, không chứng minh cải thiện.

## Giới hạn kiến trúc

Một plugin `agent-quality-engine` (AQE), Node ESM, chạy cục bộ. Cài độc lập trên AGY, Claude Code và OMP ngay P0, không cần mykit, dịch vụ mới hay Go trên repo chỉ có FE. Không tách thành bốn plugin trước khi có người dùng hoặc chu kỳ phát hành độc lập. Không tạo thư mục rỗng cho chức năng tương lai.

| Thành phần trong AQE | Trách nhiệm duy nhất | Không sở hữu |
|---|---|---|
| `core/` và `cli.mjs` | Chuẩn hóa sự kiện, lưu bằng chứng tối thiểu, tính kết quả và tổng hợp | API riêng của host, quyền commit |
| `adapters/agy/`, `adapters/claude/`, `extensions/` | Hook AGY và Claude, extension OMP, liên kết phiên và khai báo khả năng thật | Logic tính điểm hoặc phê duyệt |
| `skills/qa/` | Xác định expected độc lập, liên kết yêu cầu với case | Sửa code sản phẩm |
| `profiles/golang/`, sau đó `profiles/laravel/` | Quy ước repo, chọn và đọc check theo ngôn ngữ | Áp framework hoặc dependency mới |
| `skills/browser/` | Quan sát UI và network trong phạm vi cho phép | Tự sửa assertion hoặc sản phẩm |
| `core/routing`, `core/comparison` | Chọn mức hỗ trợ và so sánh thay đổi đã duyệt | Tự cấp quyền, tự kích hoạt lesson |

CLI là đường chạy chuẩn. Hook chỉ gửi dữ liệu tối thiểu. Khi host không có khả năng giao việc, dùng bước thủ công được ghi rõ; không giả lập sự kiện hoặc suy ra agent đã chạy. Cùng đầu vào chuẩn hóa phải cho cùng kết luận, không yêu cầu ba host cung cấp cùng dữ liệu theo dõi.

### Hợp đồng tương thích của ba host

| Host | Điểm nạp dự kiến trong AQE | Kiểm tra riêng |
|---|---|---|
| AGY | `plugin.json` và `hooks.json` ở root → `adapters/agy/hook.mjs` | Tên tool `run_command`, nhóm edit, payload và thứ tự Pre/Post; xác minh cả lệnh thất bại, không suy ra thành công từ PreToolUse |
| Claude Code | `.claude-plugin/plugin.json`, `hooks/hooks.json` → `adapters/claude/hook.mjs` | Phân biệt phiên chính, phiên con, stop và resume |
| OMP | `package.json` → `extensions/agent-quality-engine.mjs` | Thử extension trên OMP thật, không dùng Pi thay thế |

P0 ghi ma trận theo host, phiên bản và cách cài. Từng khả năng có trạng thái `native`, `cli/manual`, `unavailable` hoặc `unverified`, kèm bằng chứng, ngày kiểm và giới hạn. Chỉ tự động dùng khả năng đã xác minh; khi đổi phiên bản hoặc quyền phải kiểm lại phần liên quan. Không suy từ có manifest sang đã nạp hook, từ nhận sự kiện sang đã chạy guard, hoặc từ có browser sang có quyền truy cập. Thiếu một khả năng không chặn host khác.

| Khả năng | Khi thiếu hoặc chưa xác minh |
|---|---|
| Sự kiện tool, kết quả lệnh | Chạy check được phép qua CLI, ghi nguồn CLI; không tạo sự kiện host giả |
| ID phiên, task con, resume | Dùng run ID cục bộ và liên kết tường minh; thiếu liên kết thì không ghép. Giao việc thủ công nếu không có dispatch |
| Token, model, context | N/A, không quy thành 0 hoặc dùng để xếp hạng |
| Browser | Chọn native/MCP đã kiểm hoặc Playwright CLI có cùng kiểm soát an toàn; không có đường an toàn → BLOCKED |
| Phê duyệt, guard | Chờ nguồn độc lập. Không có bằng chứng thực thi guard thì không tuyên bố được bảo vệ, không dùng AQE thay gate |

### Điểm nối hiện có

- `my-hasness/kits.json:10-26` cấu hình workflow cho Pi, Claude và AGY; `my-hasness/runtime/phase-router.ts:5-44` đổi thinking level của Pi. Không dùng chúng làm bằng chứng OMP hỗ trợ điều phối. P0 kiểm tra cài sạch cả ba host; P6 mới nối thêm mykit tùy chọn.
- `dev-kit/plugin.json:1-9`, `dev-kit/hooks.json:1-46` là mẫu AGY. `my-hasness/manager/adapters/agy.mjs:85-162` ưu tiên plugin root, chỉ fallback sang skill lẻ khi không dùng plugin, sinh danh mục workflow riêng. Kiểm tra skill thực sự được phát hiện, không đăng ký hai lần khi đã cài độc lập.
- `my-hasness/kits.json:80-86` khai báo AGY cho evidence-guard. `evidence-guard/plugin.json` và `evidence-guard/hooks.json` đăng ký PreToolUse cho `run_command`; không thay thế Stop/SubagentStop. Tách kiểm tra guard khỏi cài AQE. Nếu guard bắt buộc nhưng không hoạt động thì chặn bước phụ thuộc, không tự bổ sung quyền.
- `my-hasness/runtime/workflows/coding.md:5-13` và `my-hasness/runtime/workflows/fixbug.md:5-12` giữ quyền chọn profile và gate hiện tại. Không tự nạp thêm toàn bộ rule; không áp quy tắc React lên Go. `dev-kit/skills/react-testing-qa/SKILL.md:14-25` tiếp tục sở hữu kiểm thử React.
- `evidence-guard/hooks/hooks.json:2-29`, `evidence-guard/package.json:10-18` là mẫu tích hợp hai host. `evidence-guard/scripts/verify.mjs:98-145` chạy tại Git root và ghi hash sau lệnh, exit, command và đuôi output. Chỉ dùng trường được phép cho bằng chứng thực thi. Không sao chép output thô, không ghi receipt, không cấp quyền commit. Đối chiếu thư mục package Go và trạng thái trước/sau riêng; không suy ra một case đã chạy từ exit 0.
- `my-hasness/runtime/workflows/verify-pw.md:7-10` ghi JSON trước khi báo cáo, có bước sửa. `my-hasness/runtime/pw-verify/before-after-report.mjs:75-96` chỉ lấy lần cuối và khóa bằng file + title. AQE dùng bộ thu lọc trước khi ghi, giữ mọi attempt; không lấy báo cáo cuối làm dữ liệu gốc. Nếu không tắt được đường ghi thô thì chặn thu, không chạy rồi lọc muộn.

## Lộ trình và quyết định qua cổng

| Phase | Việc | Bằng chứng cần có để đi tiếp |
|---|---|---|
| P0 · Khả năng host | V01, V02, V02A, V03 | CLI và plugin tối thiểu trên ba host cài sạch, ma trận khả năng và trạng thái guard riêng; chọn pilot an toàn |
| P1 · Quan sát | V04–V06 | Chuẩn hóa sự kiện ba host, tái dựng task và lần sửa, không ghi trùng, không đổi quyền hoặc hành vi; tắt thu được |
| P2 · Baseline | V07–V09 | Báo cáo công người thật, lỗi và dữ liệu thiếu; chọn một vấn đề ưu tiên có bằng chứng |
| P3 · QA độc lập | V10–V12 | Khóa nguồn expected, bác tự duyệt, bắt được test xanh nhưng sai nghiệp vụ |
| P4 · Go | V13–V15 | Đúng module, đúng subtest, đúng HTTP contract; có nhánh cancellation, race và tài nguyên |
| P5 · Browser | V16–V18 | Kiểm từng đường browser theo host trên cùng ca UI và Go, không ghi thô, không mất retry; phân biệt lỗi app và test |
| P6 · Điều phối theo nhu cầu | V19, V20, V20A, V21 | Giao theo khả năng từng host, so một agent với phương án thêm vai trò; tắt được và không nới gate |
| P7 · Cải tiến có kiểm soát | V22–V24 | Đối chứng trên ca chưa dùng, cùng thời gian theo dõi; quyết định giữ, thử tiếp hoặc hoàn tác |
| P8 · Mở rộng | V25–V27 | Laravel và khả năng tương thích được xác minh riêng; cài sạch, nâng cấp, tắt và rollback trên cả ba host |

P0–P2 là đợt đầu có thể sử dụng độc lập. Dữ liệu chưa đủ thì tiếp tục quan sát, không tuyên bố hiệu quả. Sau P3 có thể làm song song profile Go và kiểm soát thu thập browser; chỉ ghép UI/API sau khi cả hai qua kiểm tra. P6 không phải điều kiện để QA, Go hoặc Browser hoạt động độc lập. P8 không chặn phát hành các phần đã đạt.

## Dữ liệu, quyền và tính độc lập

1. Một task có ID ổn định theo repo + ticket hoặc ID cục bộ; run, attempt, quan hệ cha/con và event có ID riêng. Ghi nguồn, host, phiên bản, vai trò, profile, độ khó chốt trước, revision/worktree, môi trường, case, phiên bản expected, thời điểm và lý do. Tách `before`, lần kiểm sau implement, retry hạ tầng và rework sản phẩm. Không ghép bằng thời gian gần nhau. Không có ID tin cậy thì để chưa liên kết.
2. Kho ngoài worktree, phân vùng theo repo/run; chỉ ghi trường cho phép, nguyên tử, xử lý lặp, hủy và resume. Phản hồi sửa sai bổ sung sự kiện mới, không thay lịch sử. Áp quyền truy cập, thời hạn lưu và phương án ngừng thu trước pilot. Không thu prompt, raw stdout, cookie, URL có query, header, body, trace, video hoặc ảnh mặc định. Không lấy chuỗi lệnh từ ticket, artifact hay trang web.
3. Tách người thực hiện, người duyệt expected, công cụ thu và người phân xử. `role` do CLI khai báo không chứng minh danh tính. Ràng buộc phê duyệt với nguồn xác thực ngoài quyền ghi của agent, ID người duyệt, phiên bản case, revision và bộ bằng chứng tương ứng. Nếu cùng tài khoản có thể sửa cả lịch sử lẫn phê duyệt và không có nguồn độc lập, chỉ báo quan sát; không gắn nhãn đã duyệt. Không coi hai phiên cùng model là hai người duyệt.
4. Chỉ chạy trên môi trường được phép. Kiểm tra hành vi lệnh, fixture, đích thật, kết nối DB, redirect và tài nguyên phụ trước chạy. Không reset, migrate, seed, xóa dữ liệu hoặc ghi qua giao diện theo mặc định. GET không đảm bảo chỉ đọc. Không tự commit, push, ghi ticket, nâng quyền hay thay skill. Sự cố thu thập không phá workflow cũ; hành động mới không chứng minh được an toàn phải dừng.

## Từ yêu cầu đến kết luận

QA lập ma trận `requirement → case → expected có nguồn → assertion → actual → evidence → verdict` trước khi xem lời giải. Ưu tiên CR đã duyệt, spec hiện hành, acceptance criteria, API contract và legacy đã xác nhận theo thẩm quyền dự án. Mâu thuẫn chưa phân xử → BLOCKED. Đổi expected cần phiên bản mới và duyệt lại; không so trực tiếp hai bộ khác nhau. Không lấy implementation làm đáp án.

Tách bốn kết quả: lệnh có chạy, assertion có đúng đối tượng, yêu cầu có được phủ, kết quả thực tế có được xác nhận. Hiển thị riêng trạng thái phê duyệt và phản hồi sau bàn giao. Một ca có thể đạt kiểm thử mà chưa có dữ liệu sau bàn giao.

| Trạng thái kiểm chứng | Điều kiện |
|---|---|
| FAIL | Sai lệch đã xác nhận cho revision và expected hiện hành |
| BLOCKED | Thiếu quyền, môi trường, công cụ hoặc quyết định bắt buộc |
| UNKNOWN | Không có case, skip, chỉ có mock khi cần chạy thật, bằng chứng thiếu/cũ, retry trái ngược chưa phân xử |
| PASS | Mọi case bắt buộc có assertion hợp lệ trên đúng đầu vào và revision; đủ phê duyệt bắt buộc |

Tổng hợp FAIL > BLOCKED > UNKNOWN > PASS, vẫn liệt kê mọi case thiếu. Không chuyển lỗi hạ tầng thành lỗi sản phẩm. Lần đỏ trước sửa không làm lần sau tự động FAIL; retry xanh cùng revision không xóa đỏ. Kiểm tra workspace đổi giữa lúc chạy và bản ứng dụng thực sự được phục vụ; không ghép kết quả từ build cũ.

## Baseline và quyết định cải tiến

P2 lập baseline riêng cho AGY, Claude Code và OMP, tách native khỏi CLI/thủ công. P3 kiểm tra nguồn duyệt độc lập ở từng host. P4 dùng chung profile Go và bộ ca chuẩn. P7 chỉ so chéo host khi cùng model và phiên bản, bộ skill/rule, công cụ, quyền, revision, input, độ khó và cửa sổ theo dõi. Nếu khác hoặc không biết thì báo riêng từng nhóm, không xếp hạng host. Khi một ticket được chạy lại trên ba host, ghi ba run đối chứng chứ không biến thành ba ticket độc lập.

Chốt trước danh sách task đủ điều kiện, loại việc, độ khó, chỉ số chính, mức cải thiện tối thiểu, giới hạn công/chi phí, mẫu tối thiểu và thời gian theo dõi với chủ dự án. Phân nhóm theo repo, profile, host, model và phiên bản khi có đủ dữ liệu. Báo tử số/mẫu số, số bị loại và lý do. Một task có nhiều vai trò vẫn chỉ tính một lần. Không có số liệu là N/A, không phải 0.

| Chỉ số | Định nghĩa |
|---|---|
| Thành công lần đầu | PASS ở lần kiểm đầu sau implement / tất cả task đủ điều kiện, kể cả chưa xác định. Báo thêm tỷ lệ trên PASS + FAIL, không dùng riêng tỷ lệ này để chọn bản mới. |
| Chưa xác định | UNKNOWN và BLOCKED tách riêng / toàn bộ task đủ điều kiện; hiển thị cả task mất dấu, hủy và chưa kiểm |
| Công người | Phút sửa, kiểm và phân xử do người dùng xác nhận; số lần phải can thiệp. Không suy ra từ thời gian mở phiên |
| Làm lại và chi phí | Vòng sửa sản phẩm / task; retry hạ tầng riêng. Thời gian, token và chi phí trên task bàn giao đúng nếu có dữ liệu |
| Coverage | Yêu cầu có đủ case bắt buộc đã kết luận / mọi yêu cầu đã khóa, kể cả chưa có case |
| Báo sai và bỏ sót | Finding bị bác / finding đã phân xử; số chờ duyệt riêng. Ghi lỗi sau bàn giao theo mức độ và nguyên nhân đã xác nhận |
| Mở lại | Ticket mở lại cùng nguyên nhân trong 14 ngày / ticket có đủ 14 ngày theo dõi. Hai nhóm cùng độ chín; chưa đủ thì chưa quyết định |
| Browser và an toàn | Case trái kết quả / case lặp cùng điều kiện. Ghi riêng vi phạm quyền, lộ dữ liệu, giảm assertion và thay đổi ngoài phạm vi |

Mặc định một agent. Chỉ thêm vai trò khi cần nguồn xác nhận độc lập, chuyên môn riêng hoặc có công việc tách biệt. Không chạy hai writer chồng phạm vi. Chỉ nạp rule bắt buộc và playbook liên quan tới repo, ngôn ngữ, phạm vi file, loại lỗi và phiên bản. Đo context nếu host cung cấp, không nạp lịch sử thô.

Ba ticket độc lập cùng nguyên nhân chỉ kích hoạt điều tra, không tự tạo rule. Mỗi đề xuất có bằng chứng, phạm vi, ngoại lệ, phiên bản, hạn dùng, người duyệt, cách tắt. Duyệt thử trước khi áp dụng giới hạn; duyệt riêng trước khi đổi mặc định. So trên ca giữ lại và task mới tương đương, có nhóm quy trình cũ. Không promote nếu thiếu mẫu, cửa sổ theo dõi lệch, không đạt mục tiêu, tăng lỗi nghiêm trọng, giảm coverage, tăng tỷ lệ chưa xác định hoặc vi phạm an toàn. Không khẳng định quan hệ nhân quả từ log quan sát.

## Chưa làm mặc định

Không vector database, dashboard, nạp toàn bộ memory, điểm tổng hợp, tự viết rule, tự đổi model hay phát hành từng kit riêng. Không nhận đã hỗ trợ Spring, NestJS hoặc .NET chỉ vì phát hiện được file dự án. Cần duyệt pilot, nguồn phê duyệt độc lập và tiêu chí đo ở các cổng tương ứng trước khi bật chức năng có tác động thực tế.
