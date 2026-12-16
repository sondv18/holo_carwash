# HOLO Carwash

Phần mềm quản lý tiệm rửa xe, chăm sóc xe (detailing): **hàng chờ xe theo biển số**, nhận xe có ảnh tình trạng, gói giá theo loại xe (xe máy, 4 chỗ, 7 chỗ, xe lớn), khoang rửa và nhóm thợ chia tiền công, kiểm tra trước khi giao, gọi khách lấy xe, **thẻ rửa trả trước**, vật tư hóa chất, khiếu nại, thu chi, báo cáo. Chạy trên máy Windows không cần mạng (điện thoại, máy tính bảng, TV trong tiệm vào qua Wi-Fi) hoặc trên VPS gắn tên miền.

Giấy phép: GPL-3.0-or-later. Dựng từ khuôn HOLO Salon (cùng họ HOLO POS, HOLO Content).

## Cách tiệm dùng

```
Nhận xe (biển số, loại xe, gói, ảnh) → hàng chờ → Bắt đầu (khoang + nhóm thợ) → Xong rửa
→ Kiểm tra: Đạt / Làm lại → Gọi khách → Giao xe (thu tiền hoặc trừ thẻ rửa) → tiền công chia cho nhóm
```

Quy tắc nghiệp vụ (mã BR): [docs/02-dac-ta.md](docs/02-dac-ta.md). Kế hoạch các giai đoạn: [docs/03-ke-hoach.md](docs/03-ke-hoach.md).

## Trạng thái

Bản 0.1.0: hàng chờ xe theo biển số (chờ, đang rửa, kiểm tra, chờ giao, đã giao), nhận xe với ảnh tình trạng và giờ hẹn giao, biên nhận và hóa đơn in K80/K58, khoang rửa, nhóm thợ chia tiền công, thợ trong ca (xoay tua), phát sinh có khách đồng ý, làm lại, phiếu điều chỉnh sau giao, thẻ rửa lượt / tháng, vật tư hóa chất, khiếu nại, khách quen theo biển số, màn hình TV `/board` gọi khách lấy xe, thu chi và kiểm két, tiền công (hoa hồng, tip, lương cứng, thưởng, phạt, tạm ứng, chốt kỳ), báo cáo và xuất Excel, đăng nhập và phân quyền 4 vai trò, sáng/tối, đổi màu, menu ngang/dọc, tiếng Việt/English, bản Windows (launcher, bộ cài) và bản VPS (Docker + Caddy).

## Chạy khi phát triển

Cần Node 26 và pnpm 10.

```bash
pnpm install
pnpm dev          # máy chủ :48100 (tsx watch) + giao diện Vite :5180
pnpm typecheck && pnpm lint && pnpm test
pnpm build        # apps/web/dist + apps/server/dist/main.cjs
```

Chạy bản đã build:

```bash
CW_WEB_DIR=apps/web/dist node apps/server/dist/main.cjs
```

Mở trình duyệt tại địa chỉ máy chủ in ra, tạo tài khoản chủ tiệm.

Dữ liệu mẫu để thử (chạy khi máy chủ đang chạy, dữ liệu trống): `node scripts/demo.mjs http://127.0.0.1:48100` — tài khoản tạo ra ghi vào `.devdata/test-credentials.txt`.

## Cài trên VPS

```bash
curl -fsSL https://raw.githubusercontent.com/sondv18/holo_carwash/main/deploy/install.sh -o install.sh
sudo bash install.sh
```

Docker + Caddy (HTTPS tự động), sao lưu hằng ngày. Chi tiết: [docs/04-cai-dat-vps.md](docs/04-cai-dat-vps.md).

## Biến môi trường

| Biến | Ý nghĩa | Mặc định |
|---|---|---|
| `CW_DATA_DIR` | Thư mục dữ liệu (`carwash.db`, `secret.key`, log) | `%LOCALAPPDATA%\CarwashHoloAI\data` hoặc `~/.local/share/CarwashHoloAI/data` |
| `CW_PORT` | Cổng | 48100 (chế độ máy tự tìm cổng trống) |
| `CW_WEB_DIR` | Thư mục giao diện đã build | — |
| `CW_SECRET` | Chuỗi bí mật để mã hóa thông tin nhạy cảm (nên đặt trên VPS); nếu trống tự sinh `secret.key` | — |
| `CW_MODE` | `desktop` hoặc `server` (VPS) | desktop |
| `CW_PUBLIC_HOSTS` | Tên miền được phép (chế độ server) | — |
| `CW_SETUP_TOKEN` | Mã bắt buộc khi tạo tài khoản chủ trên VPS | sinh ngẫu nhiên, in ra log và file `setup-token.txt` |
| `CW_HOST`, `CW_ALLOW_LAN` | Địa chỉ lắng nghe (server); cho máy khác trong LAN truy cập (desktop) | 127.0.0.1 ở desktop, 0.0.0.0 ở server |
| `CW_SECURE_COOKIE`, `CW_TRUST_PROXY` | Cookie chỉ qua HTTPS; IP proxy tin cậy (sau Caddy/Nginx) | 1; loopback,uniquelocal |
| `CW_BACKUP_DIR`, `CW_BACKUP_KEEP` | Thư mục sao lưu hằng ngày; số bản giữ lại | `<dữ liệu>/backups`; 14 |

## Cấu trúc

```
apps/server     Fastify 5 + node:sqlite, API /api/v1
apps/web        React 19 + Vite + Tailwind 4 + TanStack Query
packages/shared Kiểu dữ liệu, Zod, vai trò/quyền, bản dịch
tests           Test API bằng vitest
docs            Mô tả, đặc tả, kế hoạch
```

Tài liệu chi tiết: [docs/README.md](docs/README.md).

## Miễn trừ trách nhiệm, điều khoản bổ sung, bảo mật

HOLO Carwash được cung cấp **nguyên trạng, không có bảo hành**. Tác giả chỉ chịu trách nhiệm về bản phát hành chính thức tại kho mã này; **bản do người khác sửa đổi, đóng gói lại hoặc tải từ nguồn khác thuộc trách nhiệm của người sửa đổi, phân phối**, kể cả lỗi bảo mật do họ gây ra.

- [MIEN-TRU-TRACH-NHIEM.md](MIEN-TRU-TRACH-NHIEM.md): miễn trừ trách nhiệm (tiếng Việt, có tóm tắt tiếng Anh).
- [DIEU-KHOAN-BO-SUNG.md](DIEU-KHOAN-BO-SUNG.md): điều khoản bổ sung theo Điều 7 GPL-3 (bản sửa đổi phải ghi rõ, không dùng tên và thương hiệu HOLO, bồi hoàn).
- [SECURITY.md](SECURITY.md): cơ chế bảo mật và cách báo lỗ hổng (báo riêng, không mở issue công khai).

The additional terms under GPLv3 section 7 in `DIEU-KHOAN-BO-SUNG.md` apply to this program and all modified versions.
