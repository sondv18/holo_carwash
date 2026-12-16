# 01 · Mô tả sản phẩm — HOLO Carwash

**HOLO Carwash** — phần mềm quản lý tiệm rửa xe, chăm sóc xe (detailing): nhận xe theo **biển số**,
xếp **hàng chờ xe**, giao việc cho khoang rửa và **nhóm thợ**, theo dõi xe qua các bước *chờ → đang rửa →
kiểm tra → chờ giao → đã giao*, gọi khách lấy xe, thu tiền hoặc trừ **thẻ rửa trả trước**, chia tiền công
cho nhóm thợ, sổ thu chi, vật tư hóa chất và báo cáo.

Hướng đến **tiệm rửa xe máy, ô tô**, tiệm chăm sóc xe nhỏ và vừa (1 đến 10 khoang, 2 đến 20 thợ).

Thuộc bộ sản phẩm HOLO (dựng từ khuôn HOLO Salon): chạy **offline trên một máy Windows** hoặc **trên VPS**
(nhiều máy, điện thoại, TV qua mạng), giao diện Việt / Anh, sáng / tối, mã nguồn mở GPL-3.0-or-later.

## Vấn đề của tiệm rửa xe

- Xe đông giờ cao điểm: không biết xe nào đến trước, xe nào xong, khách hỏi "bao giờ xong" thì đoán.
- Nhận xe không ghi tình trạng: xe trầy sẵn thì khách đổ cho tiệm.
- Giá khác nhau theo loại xe (xe máy, 4 chỗ, 7 chỗ, xe lớn), nhân viên nhớ nhầm giá.
- Một xe nhiều thợ cùng làm: chia tiền công tay, dễ cãi nhau.
- Phát sinh thêm dịch vụ (hút bụi, phủ bóng) không hỏi khách, lúc trả xe khách không chịu.
- Thẻ rửa trả trước ghi sổ giấy: trừ trùng, quên hạn, không biết còn mấy lượt.
- Hóa chất hết lúc nào không hay; tiền mặt cuối ca lệch không rõ vì sao.

## Giải pháp: hàng chờ xe theo biển số

1. **Nhận xe**: gõ biển số (chuẩn hóa: `51F-123.45`, `51f12345` là một xe). Xe quen thì tự hiện loại xe,
   tên khách, số điện thoại, thẻ rửa còn hiệu lực. Chọn gói theo đúng giá loại xe, chụp tối đa 6 ảnh tình
   trạng, ghi chú (trầy, móp, đồ để trong xe). Phần mềm **ước tính giờ giao** theo hàng chờ và thời gian
   các gói; in **biên nhận** cho khách.
2. **Hàng chờ**: đến trước làm trước; ưu tiên phải có lý do. Mỗi xe một thẻ trên màn hình, hiện thời gian
   chờ, giờ hẹn giao, quá giờ thì báo đỏ.
3. **Giao việc**: chọn **khoang / cầu rửa** còn trống và **nhóm thợ** (gợi ý theo thứ tự xoay tua, ai
   rảnh lâu nhất đứng đầu), chia tiền công đều hoặc theo tỷ lệ.
4. **Kiểm tra trước khi giao** (bật/tắt được): chưa đạt thì **làm lại** có lý do, đếm số lần làm lại.
5. **Gọi khách lấy xe**: màn TV hiện biển số và kêu chuông; đếm số lần gọi.
6. **Giao xe, thu tiền**: tiền mặt, chuyển khoản (VietQR), thẻ ngân hàng, chia nhiều cách; trừ lượt thẻ
   rửa (đúng xe, đúng gói, còn hạn, không trừ trùng); giảm giá cần quyền; tip cho thợ; in hóa đơn.
7. **Sau giao**: phiếu đã giao không sửa; hoàn tiền bằng **phiếu điều chỉnh** liên kết; khiếu nại gắn
   phiếu, ghi cách xử lý.

## Người dùng

| Vai trò | Việc chính |
|---|---|
| Chủ tiệm | Bảng giá theo loại xe, khoang, nhân viên, cài đặt, chốt kỳ lương, xem tất cả |
| Quản lý | Điều phối hàng chờ, kiểm tra xe, sửa giá, giảm giá, hủy phiếu, điều chỉnh, thu chi, báo cáo |
| Thu ngân | Nhận xe, giao xe, thu tiền, bán thẻ rửa, xuất vật tư, ghi khiếu nại |
| Thợ rửa | Xem hàng chờ, bắt đầu và báo xong xe mình làm, xem tiền công của mình |

## Phạm vi bản 0.1

Hàng chờ xe, phiếu xe, gói dịch vụ và khoang, thợ trong ca (xoay tua), thẻ rửa (lượt / tháng), vật tư,
khiếu nại, khách hàng theo biển số, thu chi và kiểm két, tiền công nhóm thợ, báo cáo, màn TV, in biên
nhận và hóa đơn K80/K58, xuất Excel, sao lưu.

## Ngoài phạm vi (để sau)

Đặt lịch hẹn trước, nhiều chi nhánh, tích điểm, nhắn tin Zalo/SMS tự động khi xe xong, định mức hóa chất
theo gói (tự trừ kho), chấm công theo ca, nhận diện biển số bằng camera.
