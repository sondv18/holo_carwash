# 02 · Đặc tả nghiệp vụ và kỹ thuật — HOLO Carwash

Tiền lưu **số nguyên đồng**. Thời gian lưu **mili-giây UTC**. "Ngày làm việc" tính theo múi giờ của tiệm
(Cài đặt). Mỗi quy tắc có mã `BR-xx`; test trong `tests/carwash.test.ts` đặt tên theo mã.

## 1. Trạng thái phiếu xe

```
waiting (chờ) → washing (đang rửa) → checking (kiểm tra) → ready (chờ giao) → delivered (đã giao)
                                   ↖──── làm lại ────┘ (từ checking hoặc ready)
mọi trạng thái trước delivered → cancelled (đã hủy, cần quyền và lý do)
```

Tắt *Kiểm tra trước khi giao* thì `washing → ready`.

## 2. Nhận xe

| Mã | Quy tắc |
|---|---|
| BR-01 | Biển số chuẩn hóa thành khóa (`plate_key`: chữ hoa, bỏ dấu chấm, gạch, khoảng trắng). `51F-123.45`, `51f 12345` là một xe. Biển số hợp lệ: 4–12 ký tự chữ số |
| BR-02 | Một biển số chỉ có **một phiếu đang mở** (chưa giao, chưa hủy). Nhận lại xe đang mở báo lỗi và chỉ ra phiếu cũ |
| BR-03 | Gói dịch vụ có **giá riêng theo loại xe** (xe máy, 4 chỗ, 7 chỗ, xe lớn). Loại xe để trống giá thì gói không áp dụng, không nhận. Giá, thời gian, hoa hồng **chốt vào dòng phiếu** lúc thêm |
| BR-04 | Dự kiến giao = giờ nhận + phút chờ ước tính (tổng thời gian còn lại của xe đang làm và đang chờ, chia số khoang đang dùng) + tổng phút các gói của xe. Sửa được giờ hẹn |
| BR-05 | Ảnh tình trạng: tối đa 6 ảnh mỗi phiếu, chỉ nhận ảnh JPEG/PNG/WebP dạng data URL ≤ 800.000 ký tự (giao diện tự thu nhỏ ảnh). Ảnh gắn phiếu, xóa có ghi nhật ký |
| BR-06 | Chống gửi trùng: mỗi lần mở form có `clientKey` ngẫu nhiên; gửi lại cùng mã (nhận xe, giao xe, điều chỉnh, bán thẻ) trả về kết quả cũ, không tạo thêm |
| BR-07 | Khách quen theo biển số: bảng `vehicles` nhớ loại xe, khách, số lần đến, lần cuối; nhận xe lần sau tự điền. Khách tìm theo số điện thoại; một khách nhiều xe |

## 3. Hàng chờ, khoang, thợ

| Mã | Quy tắc |
|---|---|
| BR-10 | Đến trước làm trước (`queue_seq`). Đưa lên ưu tiên phải có lý do, ghi nhật ký |
| BR-11 | Bắt đầu rửa phải chọn **khoang còn trống** và **ít nhất một thợ**. Một khoang chỉ một xe đang làm (đang rửa hoặc kiểm tra). Khoang có xe thì không tắt được |
| BR-12 | Thợ trong ca xếp theo thứ tự gợi ý (xoay tua): vào ca, nghỉ tạm, ra ca, chỉnh tay có lý do. Bật *Giao xe thì thợ xuống cuối*: bắt đầu xe nào thì mỗi thợ trong nhóm xuống cuối. Hủy phiếu thì hoàn lượt (nếu bật và thợ chưa có lượt mới) |
| BR-13 | Không nhảy cóc trạng thái (mục 1). Mỗi lần chuyển ghi `ticket_events`: từ, đến, người, thời điểm, ghi chú |
| BR-14 | Làm lại khi chưa đạt: từ kiểm tra hoặc chờ giao về đang rửa, **bắt buộc lý do**, `rework_count` tăng, không thêm tiền |
| BR-15 | Kiểm tra đạt (quyền *Kiểm tra xe*) thì chờ giao, ghi giờ xong |
| BR-16 | Gọi khách lấy xe: ghi giờ gọi, đếm số lần gọi; màn TV hiện biển số vừa gọi và kêu chuông |
| BR-17 | Đổi khoang, nhóm thợ, tỷ lệ chia khi đang làm: ghi nhật ký; tiền công chia theo nhóm **lúc giao xe** |

## 4. Phát sinh, sửa, hủy, điều chỉnh

| Mã | Quy tắc |
|---|---|
| BR-20 | Thêm dịch vụ khi xe **đã vào làm** là phát sinh: bắt buộc ghi khách đồng ý (tại chỗ, gọi điện, tin nhắn), người ghi, thời điểm, ghi chú |
| BR-21 | Bớt dịch vụ hoặc sửa giá dòng sau khi vào làm: cần quyền *Sửa giá*, bắt buộc lý do, lưu giá trước–sau. Trước khi vào làm thì người nhận xe sửa tự do |
| BR-22 | Hủy phiếu chưa giao: quyền *Sửa, hủy phiếu*, bắt buộc lý do. Phiếu hủy vẫn trong danh sách, không tính doanh thu |
| BR-23 | Phiếu **đã giao không sửa, không hủy**. Hoàn tiền / bù trừ bằng **phiếu điều chỉnh** liên kết phiếu gốc: lý do, số tiền, cách trả; tổng hoàn không vượt số đã thu trừ số đã hoàn |
| BR-24 | Kỳ lương đã chốt: không giao xe, không điều chỉnh có ngày trong kỳ (chủ tiệm mở chốt, có nhật ký) |

## 5. Giao xe, thu tiền

| Mã | Quy tắc |
|---|---|
| BR-30 | Thu tiền mặt, chuyển khoản (VietQR theo tài khoản tiệm, tạo trên máy), thẻ ngân hàng; chia nhiều cách. Tổng trả = tổng phiếu − phần thẻ rửa + tip |
| BR-31 | Giảm giá cần quyền *Sửa giá*, không vượt tạm tính; chia vào các dòng theo tỷ lệ, khớp từng đồng. Hoa hồng tính trên giá sau giảm |
| BR-32 | Mã phiếu theo ngày nhận `RX-yyMMdd-001`. **Ngày doanh thu là ngày giao** (`paid_day`) |
| BR-33 | Biên nhận khi nhận xe (biển số, loại xe, giờ hẹn, gói, tình trạng); hóa đơn khi giao (nhóm thợ, giảm giá, thẻ, tip, thanh toán, QR). Khổ K80/K58 |

## 6. Thẻ rửa trả trước

| Mã | Quy tắc |
|---|---|
| BR-40 | Thẻ gắn **một biển số** và **một gói**: thẻ lượt (số lượt) hoặc thẻ tháng (không giới hạn lượt trong hạn). Có ngày bắt đầu, hết hạn, giá bán, mã `TR-00001` |
| BR-41 | Bán thẻ thu tiền ngay, vào sổ quỹ ngày bán (tiền mặt vào quỹ). Doanh thu thẻ báo riêng |
| BR-42 | Trừ thẻ lúc giao xe, theo từng dòng: đúng biển số, đúng gói, còn hạn, còn lượt, thẻ còn hiệu lực. Dòng trả bằng thẻ không thu tiền lần nữa |
| BR-43 | Chống trừ trùng: một thẻ chỉ trừ một lần mỗi phiếu (`UNIQUE(card_id, ticket_id)`); thẻ tháng tối đa một lượt mỗi ngày; giao xe gửi lại không trừ thêm |
| BR-44 | Hủy thẻ: quyền *Quản lý thẻ*, bắt buộc lý do; hoàn tiền không vượt giá bán, ghi sổ quỹ ngày hủy |
| BR-45 | Lọc thẻ còn hiệu lực, **sắp hết hạn** (≤ 7 ngày), **sắp hết lượt** (≤ 2 lượt), hết hạn / đã hủy |

## 7. Tiền công nhóm thợ

| Mã | Quy tắc |
|---|---|
| BR-50 | Mỗi gói có hoa hồng: phần trăm giá sau giảm, hoặc số tiền cố định mỗi xe |
| BR-51 | Một xe nhiều thợ: chia đều hoặc theo tỷ lệ (`share`); tiền công và doanh thu chia khớp từng đồng (phần dư làm tròn cho người đầu) |
| BR-52 | Tiền công **lưu cố định** vào `ticket_team` lúc giao; đổi mức sau không đổi tiền cũ |
| BR-53 | Tip 100% cho thợ được tip, không tính doanh thu. Thợ chỉ xem tiền công của mình |
| BR-55 | Bảng tiền công theo kỳ: số xe, doanh thu, hoa hồng, tip, thưởng, phạt, tạm ứng, lương cứng, còn nhận; chốt kỳ; xuất Excel, in |

## 8. Vật tư, khiếu nại, báo cáo, quỹ

| Mã | Quy tắc |
|---|---|
| BR-60 | Vật tư hóa chất: nhập kho (tùy chọn ghi phiếu chi *Vật tư* tiền mặt), xuất dùng không để tồn âm, kiểm kê đặt lại tồn và **bắt buộc lý do**. Dưới mức tối thiểu thì cảnh báo |
| BR-65 | Khiếu nại gắn phiếu (hoặc chỉ biển số): nội dung, người ghi; xử lý ghi cách xử lý, người, thời điểm |
| BR-70 | Báo cáo theo kỳ: doanh thu theo ngày, **loại xe**, **gói**, **thợ** (số xe, doanh thu, tiền công, tip), cách thanh toán, phần trả bằng thẻ, bán / hoàn thẻ, hoàn tiền điều chỉnh, **thời gian chờ** và **thời gian rửa** trung bình, số làm lại, khiếu nại, thu chi, lãi lỗ đơn giản. Xuất Excel (cả danh sách phiếu) |
| BR-71 | Sổ quỹ tiền mặt theo ngày: đầu ngày + tiền mặt giao xe + bán thẻ − hoàn (điều chỉnh, hủy thẻ) + thu − chi = cuối ngày. Kiểm két ghi số đếm được và chênh lệch |

## 9. Phân quyền (BR-80)

| Quyền | Chủ tiệm | Quản lý | Thu ngân | Thợ rửa |
|---|---|---|---|---|
| Xem hàng chờ, thợ trong ca | ✓ | ✓ | ✓ | ✓ |
| Bắt đầu, báo xong xe | ✓ | ✓ | ✓ | ✓ |
| Nhận xe, giao xe, thu tiền | ✓ | ✓ | ✓ | |
| Kiểm tra đạt / làm lại | ✓ | ✓ | ✓ | |
| Vào ca, nghỉ, ra ca cho thợ | ✓ | ✓ | ✓ | |
| Chỉnh thứ tự xoay tua | ✓ | ✓ | | |
| Sửa giá, giảm giá, bớt dịch vụ | ✓ | ✓ | | |
| Sửa, hủy phiếu; điều chỉnh sau giao | ✓ | ✓ | | |
| Bán thẻ rửa | ✓ | ✓ | ✓ | |
| Hủy thẻ | ✓ | ✓ | | |
| Xuất dùng vật tư | ✓ | ✓ | ✓ | |
| Nhập kho, kiểm kê | ✓ | ✓ | | |
| Ghi / xử lý khiếu nại | ✓ | ✓ | ✓ | |
| Thu chi, báo cáo | ✓ | ✓ | | |
| Tiền công | tất cả, chốt kỳ | tất cả | | của mình |
| Gói giá, khoang, nhân viên, cài đặt | ✓ | | | |

Mọi sửa, hủy, giảm giá, điều chỉnh, ưu tiên, kiểm kê ghi **người, thời điểm, lý do** (`ticket_events`,
`audit_log`).

## 10. Dữ liệu (migration `0002_carwash_core`)

| Bảng | Nội dung |
|---|---|
| `services` | Gói: nhóm, `price_moto/car4/car7/large` (NULL = không áp dụng), `minutes`, hoa hồng, thứ tự, bật/tắt |
| `bays` | Khoang / cầu rửa |
| `staff`, `staff_rotation`, `shifts`, `rotation_logs` | Nhân viên, thứ tự xoay tua, ca, lịch sử |
| `customers`, `vehicles` | Khách; xe theo `plate_key` (loại xe, khách, số lần, lần cuối) |
| `tickets` | Phiếu: mã, ngày nhận, ngày giao, biển số, loại xe, trạng thái, khoang, `queue_seq`, ưu tiên, các tổng, phần thẻ, tip, đã hoàn, các mốc giờ, số lần gọi, số lần làm lại, `client_key`, `deliver_key`, hủy |
| `ticket_lines` | Dòng: tên, giá, phút, hoa hồng chốt; phát sinh và khách đồng ý; thẻ đã trừ; giảm giá phân bổ; bớt (người, lý do) |
| `ticket_team` | Nhóm thợ: tỷ lệ, doanh thu và tiền công chia lúc giao |
| `ticket_events`, `ticket_photos` | Nhật ký trạng thái; ảnh tình trạng |
| `payments`, `ticket_tips`, `ticket_adjustments` | Thanh toán, tip, phiếu điều chỉnh |
| `wash_cards`, `card_uses` | Thẻ rửa; lượt dùng `UNIQUE(card_id, ticket_id)` |
| `supplies`, `supply_moves` | Vật tư, nhập / xuất / kiểm kê |
| `complaints` | Khiếu nại |
| `cash_entries`, `cash_counts` | Thu chi, kiểm két |
| `payroll_items`, `payroll_periods`, `staff_salaries` | Thưởng phạt tạm ứng, kỳ chốt, lương cứng |
| `settings`, `audit_log`, `users`, `sessions` | Theo khuôn |

## 11. Cập nhật tức thời

Máy chủ phát sự kiện qua SSE `/api/v1/events` (`tickets`, `rotation`, `catalog`); màn hàng chờ, TV,
danh sách phiếu tự tải lại, và vẫn tải lại mỗi 30 giây. Màn `/board` báo khi mất kết nối.

## 12. Kiểm thử bắt buộc

- Mỗi mã BR có ít nhất một test API (fastify inject) trong `tests/carwash.test.ts`.
- Tiền: giảm giá, hoa hồng chia nhóm, tip, thẻ, hoàn tiền khớp từng đồng.
- Gửi trùng (BR-06, BR-43) không tạo thêm bản ghi.
- i18n đủ bản dịch tiếng Anh (`tests/i18n.test.ts`).
