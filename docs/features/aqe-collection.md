# [FEAT] Kiểm tra danh sách và nguồn build bằng AQE

## TL;DR
AQE so sánh request, dữ liệu trả về và danh sách hiển thị với một GET đối chứng. Kết quả nghiệp vụ không thay thế bằng chứng build hay chữ ký QA.

## 1. Bối cảnh & Mục tiêu
- **Vấn đề hiện tại:** [Grafana #116440](https://github.com/grafana/grafana/issues/116440) minh họa trường hợp HTTP 200 nhưng gợi ý tag vượt phạm vi thư mục. Cùng phiên bản phát hành chưa chắc cùng commit.
- **Mục tiêu:** Kiểm tra màn không có header của fixture; phân biệt lỗi request, API và hiển thị.
- **Success metric:** Giữ được sai khác nghiệp vụ khi nguồn build chưa khớp mà không cấp coverage hay verdict cho checkout đó.

## 2. Phạm vi
| In Scope (Làm) | Out of Scope (Không làm) |
| :--- | :--- |
| GET local đã duyệt, JSON, list, combobox, liên kết, bảng, chi tiết, đối chứng, kiểm SHA-256 và commit | Trang cần đăng nhập, thao tác ghi, tự cấp quyền, tự chứng thực nhà phát hành, tự cập nhật baseline |

## 3. User Story & Flow
- **Ai:** QA kiểm thử ứng dụng local với dữ liệu thử.
- **Muốn:** Xem lỗi quan sát được ngay cả khi không thể ký duyệt.
- **Để:** Phân công điều tra đúng lớp và không kết luận nhầm revision.

**Flow chính:**
1. Từ checkout AQE chạy `npm ci` và `npm run setup:browser`. Chuẩn bị kế hoạch đã duyệt ngoài worktree đích.
2. Chạy `node "$AQE" browser-plan < plan.json` với `AQE` là đường dẫn tuyệt đối đến `cli.mjs`. Kết quả là mảng case đã khóa bằng hash toàn bộ plan. Thêm `check` và `command` vào mỗi case, đưa vào `oracle.requirements[].cases` cùng nguồn yêu cầu độc lập. Không thay đổi plan sau khi đăng ký.
3. Đặt `oracle.artifact` gồm `kind` (`docker` hoặc `release`), `sha256` (64 ký tự hex thường, bỏ tiền tố), `commit` (40 hoặc 64 ký tự hex thường). Lấy cặp digest và commit từ nguồn phát hành tin cậy. Với Docker dùng repo digest, không dùng tag. Thiếu nguồn tin cậy chỉ chạy demo.
4. Từ worktree đích, dùng `register`, `attempt ... after` và `qa-begin` theo [quy trình QA](../../skills/qa/references/case-design.md). Đặt `AQE_ARTIFACT_TARGET` là tên/ID container đang chạy hoặc đường dẫn tuyệt đối tới file phát hành cho cả `qa-begin` và `qa-capture`.
5. Qua evidence-guard chạy đúng lệnh đã đăng ký, ví dụ `node /opt/aqe/cli.mjs browser-filter < /tmp/approved/plan.json > /tmp/approved/result.json` trong thư mục riêng đã bảo vệ. Đưa JSON kết quả vào `qa-capture` qua stdin. Dừng run trước `qa-review`. Không dùng bản nháp chưa ký để duyệt.

## 4. Specs Chi Tiết
- **UI/UX:** CLI chỉ đọc. List quan sát khi tải trang; combobox nhận ArrowDown sau khi heading hiển thị. Không chọn option. Không xác định được phần tử trả `SELECTOR`; thiếu request hoặc build không ổn định chặn lượt chạy. Với danh sách rỗng, chỉ định `emptyText` khớp chính xác phần tử báo rỗng.
- **Logic:** `FE_REQUEST` khi request sai, API gốc sai, UI phản ánh API gốc và GET đối chứng đúng. `API` khi request đúng, phản hồi sai lặp lại và UI phản ánh phản hồi. `FE_RENDER` khi API đúng nhưng UI sai. `UNSTABLE` khi cùng request cho hai phản hồi khác nhau. `INCONCLUSIVE` khi chưa tách được nguyên nhân. `MATCH` không phải phê duyệt.
- **Data:** Ví dụ cấu trúc cho ứng dụng local có API trả `{items:[{name:...}]}` và `/health` trả `commit`. Phải thêm mọi URL tài nguyên thực tế được phép trước khi chạy.

```json
{
  "mode":"collection",
  "urls":["http://127.0.0.1:4567/names","http://127.0.0.1:4567/health","http://127.0.0.1:4567/api","http://127.0.0.1:4567/api?folder=a"],
  "scope":{"role":"Viewer","dataset":"demo","locale":"en-US","timezoneId":"UTC","viewport":{"width":1280,"height":800}},
  "buildUrl":"http://127.0.0.1:4567/health","buildField":"commit",
  "cases":[{"id":"A","url":"http://127.0.0.1:4567/names","heading":"Names","role":"combobox","label":"Tag filter","requests":["http://127.0.0.1:4567/api","http://127.0.0.1:4567/api?folder=a"],"control":"http://127.0.0.1:4567/api?folder=a","path":["items"],"key":"name","stripCount":true,"unordered":true,"expected":{"status":200,"rows":["only-a","shared"]}}]
}
```

`path` trỏ tới mảng, bỏ `key` với mảng chuỗi. `stripCount` chỉ bỏ hậu tố dạng ` (2)` trên UI; `unordered` bỏ thứ tự, không loại trùng. `requests` chỉ chứa các URL ứng viên cho một lần tải danh sách; `control` là URL đúng, so chính xác cả query. `business` so dữ liệu; `execution` xác nhận receipt đúng lệnh; `observed` còn yêu cầu đúng môi trường, workspace và build; `verdict` áp dụng duyệt độc lập. Không có pin thì giữ quy tắc `build` bằng fingerprint workspace của luồng cũ, không dùng commit thay fingerprint.

- **Phân quyền:** Chỉ GET tại một origin `127.0.0.1`, phiên Chromium mới mỗi case, không chuyển tiếp credential. `role` và `dataset` là điều kiện người vận hành khai báo, không phải xác thực danh tính.

### Cấu hình theo màn (FIX-15, FIX-16)

Giữ `mode`, `scope`, `buildUrl`, `buildField` và danh sách `urls` đã duyệt như trên. Thay `cases` và thêm `screens` vào cùng JSON. Ví dụ dưới đây dùng một màn cho nhiều bộ lọc, không cần viết script thu thập:

```json
{
  "screens": {
    "search": {"role":"link","selector":".subject b","path":["messages"],"key":"Subject","unordered":true},
    "grid": {"role":"table","selector":"tbody td.name","path":["items"],"key":"name"},
    "summary": {"role":"detail","selector":"td strong","path":[],"key":"Subject","dom":true,"whiteSpace":"pre-wrap"}
  },
  "cases": [
    {"id":"One","screen":"search","url":"http://127.0.0.1:4567/search?q=A","requests":["http://127.0.0.1:4567/api?q=A"],"control":"http://127.0.0.1:4567/api?q=A","expected":{"status":200,"rows":["A"]}},
    {"id":"None","screen":"search","url":"http://127.0.0.1:4567/search?q=B","requests":["http://127.0.0.1:4567/api?q=B"],"control":"http://127.0.0.1:4567/api?q=B","emptyText":"No results for B","expected":{"status":200,"rows":[]}}
  ]
}
```

- `link` và `table`: chọn phần tử con hiển thị bên trong liên kết hoặc bảng. `detail`: chọn đúng một phần tử hiển thị trên trang, `path` trỏ tới một đối tượng hoặc chuỗi thay vì mảng. Không tìm thấy hay có nhiều giá trị chi tiết trả `SELECTOR`, không cấp PASS.
- Tối đa 50 màn. Mỗi case tham chiếu một tên đã khai báo, không ghi đè cấu hình màn. Thay selector hoặc điều kiện so sánh làm thay đổi hash toàn bộ plan. Dùng `browser-plan` lại và đăng ký lượt mới trước khi chạy.
- `uiMatches` so `innerText`. `dom: true` thêm `domMatches` so `textContent`. `whiteSpace` thêm `whiteSpaceMatches` cho mọi phần tử khi mong đợi có dòng. Giá trị cho phép: `normal`, `nowrap`, `pre`, `pre-wrap`, `pre-line`, `break-spaces`. Báo cáo chỉ chứa kết quả so sánh, không chứa nội dung thô.
- Chỉ đặt `whiteSpace` khi CSS cụ thể là yêu cầu. Nếu API và chữ hiển thị đúng nhưng CSS đã khóa sai, kết quả vẫn là `FE_RENDER`. Để kiểm tra riêng hành vi, bỏ `whiteSpace` ở một plan độc lập. Không cấp phép GET chi tiết nếu đọc làm thay đổi dữ liệu.

### Kiểm tra trước khi chạy (FIX-18)

Đăng ký loại `browser`, môi trường `local`, cùng `dataset` với `scope.dataset`. Đặt `AQE_ARTIFACT_TARGET` trước `qa-begin`. Dùng plan bao phủ đúng các case và assertion đã đăng ký. Sau `qa-begin`, trong worktree đích:

```sh
export AQE_RUN="$TOKEN"
node "$AQE" browser-preflight "$AQE_RUN" < "$PLAN"
node "$GUARD" verify --name checked -- "node $AQE browser-filter --preflight < $PLAN > $RESULT"
```

Ví dụ dùng đường dẫn tuyệt đối tin cậy không có khoảng trắng. Khóa đúng tên check và lệnh đã mở rộng biến trước khi đăng ký. Không ghi token vào lệnh đã khóa. Lệnh đầu là chẩn đoán tùy chọn. Lệnh thứ hai tự kiểm tra lại trước khi mở màn và đối chiếu runtime với commit đã khóa trước và sau từng case. `browser-filter` không có cờ vẫn dùng luồng cũ.

- `READY` chỉ xác nhận điều kiện chạy. Không phải receipt, quyền phê duyệt hoặc bằng chứng nghiệp vụ. Tiếp tục `qa-capture`, `stop` và `qa-report` như trước.
- Nếu chưa bắt đầu, đã capture, sai attempt, dataset, plan, workspace, pin, digest, source hoặc runtime, lệnh trả mã khác 0. Kiểm tra Chromium và GET `buildUrl` sau các bước kiểm tra local. Không chạy case khi preflight thất bại. Đăng ký mới nếu cần đổi oracle hoặc plan.
- Kiểm tra không chứng minh tác giả của build hay quyền truy cập thật. Không suy kết quả từ file output cũ sau lỗi.

## 5. Cách Triển Khai
- **Kiến trúc:** `cli.mjs` gọi `collectionPlan` và `observeCollections` qua `withBrowser`, sau đó `compareCollection`. `core/qa.mjs` dùng `inspectArtifact` trước và sau; `core/verdict.mjs` phân tách bằng chứng. Quyết định: extend.
- **Component ảnh hưởng:** Các module trên, `core/oracle.mjs`, `adapters/artifact.mjs`, `skills/browser/{collection,policy,correlate,preflight}.mjs`, `tests/{verdict.test,filter.spec}.mjs`.
- **Phụ thuộc:** Git sạch, Playwright Chromium, evidence-guard và Docker local nếu dùng container. Không cần migration.

## 6. Trường hợp đặc biệt & Rủi ro
- `UNAVAILABLE`, `DIGEST_MISMATCH`, `SOURCE_MISMATCH`, `CHANGED` hoặc commit runtime sai không cấp bằng chứng hợp lệ. Cùng tag không đủ. Digest và commit được so với pin của QA, không tự xác minh chữ ký nhà phát hành hoặc chứng minh endpoint do chính file/container đó phục vụ. QA phải kiểm tra đường phục vụ và nguồn pin riêng.
- Không dùng cho danh sách ảo hóa hoặc trang dùng nhiều request không phân biệt được. Chỉ quan sát hàng có trong DOM. Giới hạn 50 case, 1.000 hàng mỗi tập, 2.048 URL chính xác; không nhập dữ liệu nhạy cảm.

## 7. Checklist Done
- [x] Kiểm tra list 0, 1, 3, 80 dòng và điều kiện từ chối URL.
- [x] Kiểm tra bảng có ô ẩn, khoảng trắng trong liên kết và selector chi tiết không duy nhất bằng fixture.
- [x] Chạy lại Mailpit #450 và #238 trước/sau sửa bằng `browser-filter` với thư giả, tách tiêu chí CSS khỏi hành vi hiển thị.
- [x] Kiểm tra hai thư mục Grafana cô lập với dữ liệu thử và GET đối chứng.
- [x] Xác nhận trường hợp digest hoặc source sai không cấp verdict hợp lệ.
- [x] Preflight trên bốn build Mailpit demo, chặn sai dataset, plan và digest.
- [ ] Xác minh độc lập với bản phát hành có nguồn đã ký và reviewer thật.

## 8. Câu hỏi mở
- [ ] Nguồn nào do nhóm phát hành quản lý sẽ cung cấp cặp digest và commit đã duyệt cho từng dự án?
