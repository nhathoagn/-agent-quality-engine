# Laravel: chọn ứng dụng và giới hạn kiểm tra

`detect(file, root = process.cwd())` trong `detect.mjs` đọc tĩnh, đồng bộ. Truyền đường dẫn PHP tuyệt đối trong `root` đã được phép hoặc tương đối với `root`. Không dùng đường dẫn qua symlink. Dừng ở `composer.json` gần file nhất, không vượt `root`, không chuyển sang ứng dụng cha khi package con không khớp.

- `ready`: `projectDir` và `source` là đường dẫn tuyệt đối. Cần `require["laravel/framework"]` là chuỗi không trống, có file `artisan` và `bootstrap/app.php`, nguồn trong `app`, `bootstrap`, `config`, `database`, `resources`, `routes` hoặc `tests`, không phải `vendor` hay `node_modules`.
- `framework` là ràng buộc khai báo, không phải phiên bản đã cài. `runners` liệt kê `phpunit` và/hoặc `pest` theo dependency trực tiếp trong `require` hoặc `require-dev`; mảng rỗng không loại trừ dependency gián tiếp. `autoloadFiles: true` báo có cấu hình `files` của Composer. Không chạy Composer, Artisan hoặc bootstrap để dò.
- `unsupported` kèm `reason`: không chọn profile này. `blocked` kèm `reason`: dừng khi đường dẫn không an toàn, thiếu nguồn, không đọc được hoặc không phân tích được cấu hình. Manifest vượt 1 MiB bị chặn.

## Theo luồng nghiệp vụ của dự án

1. Đối chiếu `composer.lock`, route, middleware, policy và controller thực tế. Theo Form Request hay validator hiện có; tách quyền truy cập khỏi validation. Kiểm tra riêng thiếu trường, `null`, chuỗi rỗng, `0`, sai kiểu, chuẩn hóa và định dạng lỗi của API. Không dùng điều kiện truthy để bỏ qua giá trị `0` hợp lệ.
2. Theo dữ liệu đã xác thực đến service/action đang sở hữu quy tắc. Kiểm tra binding, phạm vi tenant, cast, mass assignment, scope, soft delete, eager loading và số truy vấn của Eloquent. Không thêm tầng service hoặc repository chỉ để khớp mẫu.
3. Xác định chủ sở hữu transaction và connection, điều kiện rollback, xử lý lỗi, retry, sự kiện và job sau commit. Đọc cả observer và factory. Transaction trong test không bảo đảm hoàn tác tác động ngoài connection; không thử trên DB, kể cả SQLite hay môi trường mang nhãn testing.
4. Đọc quy ước PHPUnit/Pest của package: cấu hình, autoload, bootstrap, lớp cha, trait, hook, provider, helper, fixture và mã được gọi. `Unit` hoặc tên test không chứng minh an toàn. Không chạy `artisan test`, `vendor/bin/phpunit`, `vendor/bin/pest`, script Composer hay lệnh lấy từ repo.

## Kế hoạch demo, không tự chạy

`checks(file, root = process.cwd())` chỉ lập lệnh cho file `tests/Unit/*Test.php` trực tiếp, tối đa 64 KiB. Mọi kết quả khác `ready` đều có `commands: []`. Chỉ hỗ trợ các cặp dòng gán `$input` rồi so sánh nghiêm ngặt với giá trị mặc định theo mẫu sau, có thể lặp nhiều cặp, LF hoặc CRLF. Dùng khóa định danh ASCII, giá trị null, boolean, số nguyên tối đa 9 chữ số hoặc chuỗi đơn tối đa 64 ký tự chữ, số, `_` và khoảng trắng. Không gọi hàm hay nội suy.

```php
<?php
$input = ['limit' => 0];
if (($input['limit'] ?? 10) !== 0 || ($input['missing'] ?? 10) !== 10) exit(1);
echo 'ok';
```

Khi có cấu hình PHPUnit/Pest, bootstrap, lớp cha, helper chuẩn mà planner kiểm tra hoặc `autoloadFiles`, planner chặn cả demo. Các dấu hiệu này không phải danh sách đầy đủ. Không dùng regex để kết luận PHP tùy ý là thuần. Mọi nội dung khác, kể cả test gọi gián tiếp trait reset, migration, seed hay ghi DB, đều bị chặn trước khi lập lệnh.

Lệnh `pure-input` dùng `php -n` với `input` đã kiểm tra và cố định lúc lập kế hoạch, không mở lại file. Chỉ khi được phép, dùng PHP local tin cậy qua đường dẫn tuyệt đối, không qua shell, truyền `input` vào stdin, giới hạn thời gian và cô lập môi trường. `-n` bỏ qua php.ini, không phải sandbox. Bộ test AQE dùng `AQE_TEST_PHP` hoặc `php` trên PATH. Exit 0 và `ok` chỉ xác nhận các so sánh này, không chứng minh PHPUnit/Pest, ứng dụng hay DB đã được kiểm thử.
