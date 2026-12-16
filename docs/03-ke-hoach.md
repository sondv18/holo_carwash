# 03 · Kế hoạch xây dựng — HOLO Carwash

Nguyên tắc:
- **Dựng từ khuôn HOLO Salon** (anh em gần nhất: thợ, xoay tua, tiền công, thu chi, báo cáo, màn TV), giữ
  đăng nhập, phân quyền, i18n, giao diện sáng / tối và màu, launcher Windows, bộ cài, Docker, CI. Thay
  "phiếu nhập khi cắt xong" bằng **hàng chờ xe theo biển số** có trạng thái.
- **Mỗi giai đoạn kết thúc bằng một bản dùng được.**
- Quy tắc nghiệp vụ lấy theo mã trong `02-dac-ta.md`; test đặt tên theo mã (ví dụ `BR-43 chống trừ trùng`).
- Giấy phép và miễn trừ theo khuôn: `MIEN-TRU-TRACH-NHIEM.md`, `DIEU-KHOAN-BO-SUNG.md`, `SECURITY.md`,
  ô đồng ý ở màn Thiết lập lần đầu.

## Tên

| | Giá trị |
|---|---|
| Tên hiển thị | HOLO Carwash |
| Tên kỹ thuật (exe, thư mục dữ liệu, registry, mutex) | `CarwashHoloAI` |
| Repo | GitHub `sondv18/holo_carwash` (thư mục máy `D:/ai_code/holo_carwash`) |
| Thư mục dữ liệu Windows | `%LOCALAPPDATA%\CarwashHoloAI\data` (file `carwash.db`) |
| Tiền tố biến môi trường | `CW_` (`CW_DATA_DIR`, `CW_WEB_DIR`, `CW_PORT`, `CW_MODE`, `CW_ALLOW_LAN`, `CW_PUBLIC_HOSTS`) |
| Khóa localStorage | `cw.` |
| Cookie phiên | `cwsid` (khác `chsid` của HOLO Salon để hai phần mềm cùng máy không đăng xuất lẫn nhau) |
| Gói | `@carwash/shared`, `@carwash/web`, `@carwash/server` |
| Cổng mặc định | 48100 |
| Ảnh Docker | `ghcr.io/sondv18/holo_carwash` |

> Đã phát hành thì **không đổi tên kỹ thuật** (thư mục dữ liệu, exe, registry, cookie) — máy đã cài sẽ
> mất dữ liệu hoặc phiên. Chỉ đổi tên hiển thị.

## Giai đoạn 0 — Dựng khung ✓

- Sao chép HOLO Salon, đổi tên theo bảng trên, phiên bản 0.1.0 ở 4 `package.json`.
- Biểu tượng xe (favicon, đăng nhập, menu); rà bỏ chữ của ngành tóc.
- Vai trò Chủ tiệm, Quản lý, Thu ngân, Thợ rửa và bảng quyền mục 9 của `02-dac-ta.md`.

**Xong khi:** typecheck, lint, test, build qua; đăng nhập được.

## Giai đoạn 1 — Hàng chờ xe, thẻ rửa → bản 0.1 ✓

| STT | Phần | Mã quy tắc |
|---|---|---|
| 1 | Gói dịch vụ giá theo loại xe, thời gian, hoa hồng; khoang / cầu rửa | BR-03, BR-11 |
| 2 | Nhận xe: biển số, loại xe, gói, ảnh tình trạng, giờ hẹn, khách quen, biên nhận | BR-01…BR-07, BR-33 |
| 3 | Hàng chờ: ưu tiên, bắt đầu (khoang + nhóm thợ), kiểm tra, làm lại, gọi khách; nhật ký trạng thái | BR-10…BR-17 |
| 4 | Phát sinh có khách đồng ý, bớt / sửa giá có lý do, hủy, phiếu điều chỉnh sau giao | BR-20…BR-24 |
| 5 | Giao xe: thu nhiều cách, VietQR, giảm giá, tip, trừ thẻ, hóa đơn | BR-30…BR-33 |
| 6 | Thẻ rửa lượt / tháng: bán, dùng, hủy, lọc sắp hết hạn | BR-40…BR-45 |
| 7 | Tiền công nhóm thợ, bảng tiền công, chốt kỳ | BR-50…BR-55 |
| 8 | Vật tư hóa chất, khiếu nại | BR-60, BR-65 |
| 9 | Báo cáo, xuất Excel, sổ quỹ và kiểm két | BR-70, BR-71 |
| 10 | Màn TV `/board`: chờ, đang rửa, mời nhận xe, chuông gọi | BR-16 |
| 11 | Phân quyền 4 vai trò | BR-80 |

**Xong khi:** một ngày của tiệm 3 khoang, 5 thợ chạy trọn trên phần mềm: vào ca, nhận 20 xe, giao việc,
một xe làm lại, một xe phát sinh, bán và dùng thẻ rửa, giao xe, kiểm két cuối ca; số liệu báo cáo khớp.

## Giai đoạn 2 — Hoàn thiện → bản 0.2

- Định mức hóa chất theo gói (giao xe tự trừ kho), giá vốn mỗi xe.
- Nhắn khách khi xe xong (mẫu tin nhắn, mở Zalo/SMS trên điện thoại).
- Đặt lịch trước theo khung giờ, giữ chỗ khoang.
- In tem dán kính (biển số, giờ hẹn); quét mã phiếu.
- Dữ liệu mẫu ngay trong phần mềm và nút xóa dữ liệu mẫu.

## Giai đoạn 3 — Phát hành → bản 1.0

- Hướng dẫn sử dụng, video giới thiệu; kiểm thử ở tiệm thật ít nhất một tuần.
- Phát hành `v1.0.0`: Setup.exe, portable.zip, Docker, `install.sh`.

## Để sau 1.0

Nhiều chi nhánh, tích điểm, nhận diện biển số bằng camera, chấm công theo ca, bán phụ kiện có tồn kho
(hoặc kết nối HOLO POS).
