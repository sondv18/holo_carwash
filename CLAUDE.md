# HOLO Carwash — ghi chú cho Claude

- Phần mềm tiệm rửa xe: hàng chờ xe theo **biển số** (chờ → đang rửa → kiểm tra → chờ giao → đã giao), khoang và nhóm thợ chia tiền công, thẻ rửa trả trước, vật tư, khiếu nại. Nghiệp vụ và mã quy tắc (BR-xx) ở `docs/02-dac-ta.md`; test đặt tên theo mã trong `tests/carwash.test.ts`.
- Monorepo pnpm: `apps/server` (Fastify 5 + node:sqlite), `apps/web` (React 19 + Vite 7 + Tailwind 4), `packages/shared` (alias `@carwash/shared`). Dựng từ khuôn HOLO Salon (`D:/ai_code/salon_holoai`, chỉ đọc).
- Node 26 portable trên máy dev: `export PATH="/d/ai_code/pos_local/.tools/node:$PATH"` (dạng `D:/` không chạy trong Git Bash); dùng `pnpm exec`, không dùng npx.
- Kiểm tra trước khi commit: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`.
- Giao diện tiếng Việt qua `t()`; câu mới phải có bản tiếng Anh: `node scripts/i18n.mjs missing` rồi `merge`. Thông báo lỗi máy chủ cũng dịch qua `en.ts` (khớp mẫu `{tên}`).
- Mọi route API nằm trong `apps/server/src/http/routes.ts`; kiểm quyền bằng `requirePerm` (`app/perm.ts`) theo bảng quyền `packages/shared/src/roles.ts`. Nghiệp vụ phiếu xe ở `app/tickets.ts`, thẻ ở `app/cards.ts`, vật tư và khiếu nại ở `app/supplies.ts`.
- Tiền lưu số nguyên đồng. Thời gian lưu mili-giây UTC. Biển số so khớp bằng `plate_key` (`normalizePlate`).
- Thao tác ghi tiền (nhận xe, giao xe, điều chỉnh, bán thẻ) có `clientKey` chống gửi trùng.
- Migration chỉ thêm mới trong `db/migrations.ts`, không sửa migration đã phát hành.
- Máy chủ đọc `index.html` một lần lúc khởi động: build lại web thì phải khởi động lại máy chủ.
- Dữ liệu mẫu: `node scripts/demo.mjs <url>` trên máy chủ trống; tài khoản thử ghi vào `.devdata/test-credentials.txt` (không in ra chat, không commit).
- Tài liệu sản phẩm: `docs/`.
