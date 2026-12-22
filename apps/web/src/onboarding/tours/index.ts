// SPDX-License-Identifier: GPL-3.0-or-later
// Nội dung các tour của HOLO Carwash. Chỉ là dữ liệu: câu tiếng Việt gốc (dịch ở ../i18n.en.ts) + tên data-tour.
// Thêm tour mới: viết một TourDef, thêm vào TOURS, gắn data-tour="..." vào JSX của màn tương ứng,
// thêm bản dịch tiếng Anh vào ../i18n.en.ts. onboarding.test.ts tự kiểm tra selector có trong mã nguồn.
// Quyền (perms) lấy đúng quyền của menu / nút trong app (packages/shared/src/roles.ts).
import type { ChecklistItemDef, JourneyDef, TourDef } from '../types.ts';

const welcome: TourDef = {
  id: 'welcome',
  title: 'Chào mừng đến HOLO Carwash',
  screen: 'Tổng quan',
  summary: 'Làm quen menu, báo cáo nhanh và danh sách việc cần làm.',
  routes: ['/dashboard'],
  steps: [
    {
      route: '/dashboard',
      title: 'Chào mừng đến HOLO Carwash',
      body: 'Hướng dẫn sẽ đi lần lượt qua các màn chính của tiệm rửa xe, theo đúng đường đi của một chiếc xe: nhận xe, rửa, kiểm tra, giao xe thu tiền. Bấm "Tiếp" để xem, "Bỏ qua" để dừng; mở lại và tiếp tục bất cứ lúc nào ở mục Hướng dẫn.',
    },
    {
      target: ['nav-main', 'nav-mobile-menu'],
      title: 'Menu chính',
      body: 'Hàng chờ xe, Phiếu xe, Thẻ rửa, Vật tư, Thu chi, Tiền công, Cài đặt. Bạn chỉ thấy các màn mà tài khoản được phép dùng.',
      side: 'right',
    },
    {
      target: 'onb-checklist',
      optional: true,
      title: 'Việc cần làm để bắt đầu',
      body: 'Danh sách 6 việc tự đánh dấu khi bạn làm xong (tính từ dữ liệu của tiệm). Bấm một việc để được hướng dẫn từng bước.',
      side: 'bottom',
    },
    {
      target: 'onb-help',
      title: 'Cần trợ giúp?',
      body: 'Nút ❓ ở góc màn hình mở hướng dẫn từ màn đang xem đến hết, hoặc chỉ màn đó. Trang Hướng dẫn trong menu cho xem lại toàn bộ hoặc tiếp tục từ chỗ dừng.',
      side: 'left',
    },
  ],
};

const shop: TourDef = {
  id: 'shop',
  title: 'Cài đặt tiệm',
  screen: 'Cài đặt tiệm',
  summary: 'Thông tin in trên phiếu, quy tắc hàng chờ và xoay tua thợ.',
  routes: ['/settings'],
  perms: ['settings.manage'],
  steps: [
    {
      target: 'settings-shop',
      route: '/settings',
      title: 'Thông tin tiệm',
      body: 'Tên tiệm, địa chỉ, số điện thoại. Các thông tin này hiện trên màn hình TV và in trên phiếu xe.',
      side: 'bottom',
    },
    {
      target: 'settings-rules',
      title: 'Quy tắc hàng chờ',
      body: 'Bắt đầu rửa thì nhóm thợ xuống cuối danh sách (xoay tua), có bước kiểm tra trước khi giao hay không, hủy phiếu thì hoàn lượt, mỗi ngày xếp lại từ đầu.',
      side: 'top',
    },
    {
      target: 'settings-save',
      title: 'Lưu cài đặt',
      body: 'Bấm "Lưu thay đổi" sau khi sửa. Việc này trong danh sách tự đánh dấu xong khi đã có số điện thoại hoặc địa chỉ.',
      side: 'bottom',
    },
  ],
};

const services: TourDef = {
  id: 'services',
  title: 'Gói dịch vụ và khoang rửa',
  screen: 'Gói dịch vụ',
  summary: 'Bảng giá theo loại xe, tiền công thợ, khoang hoặc cầu rửa.',
  routes: ['/settings'],
  perms: ['catalog.manage'],
  steps: [
    {
      target: 'settings-tabs',
      route: '/settings',
      title: 'Tab Gói dịch vụ, khoang rửa',
      body: 'Bấm tab "Gói dịch vụ, khoang rửa" để lập bảng giá: rửa thường, rửa gầm, hút bụi, phủ bóng…',
      side: 'bottom',
      advanceWhen: { appear: 'services-add' },
    },
    {
      target: 'services-add',
      optional: true,
      title: 'Thêm gói',
      body: 'Mỗi gói có giá theo từng loại xe (xe máy, xe con, xe lớn), thời gian làm dự kiến và tiền công chia cho nhóm thợ. Lúc nhận xe chỉ cần bấm chọn.',
      side: 'left',
    },
    {
      target: 'bays-add',
      optional: true,
      title: 'Khoang / cầu rửa',
      body: 'Khai các khoang hoặc cầu rửa của tiệm. Xe đang làm chiếm một khoang, màn Hàng chờ cho biết khoang nào còn trống.',
      side: 'left',
    },
  ],
};

const staff: TourDef = {
  id: 'staff',
  title: 'Nhân viên và thợ',
  screen: 'Nhân viên',
  summary: 'Thêm thợ, lương cứng, tài khoản đăng nhập theo vai trò.',
  routes: ['/staff'],
  perms: ['users.manage'],
  steps: [
    {
      target: 'staff-add',
      route: '/staff',
      title: 'Thêm nhân viên',
      body: 'Thêm thợ để họ có tên trên danh sách thợ trong ca và được chia tiền công. Chỉ tạo tài khoản đăng nhập khi người đó cần dùng phần mềm: quản lý, thu ngân, thợ.',
      side: 'left',
    },
    {
      target: 'staff-list',
      title: 'Danh sách nhân viên',
      body: 'Người nghỉ việc thì bỏ chọn Đang làm, lịch sử phiếu và tiền công vẫn giữ.',
      side: 'top',
    },
  ],
};

const receive: TourDef = {
  id: 'receive',
  title: 'Nhận xe',
  screen: 'Nhận xe',
  summary: 'Nhận xe theo biển số, chọn gói, giao thợ, xem màn hình TV.',
  routes: ['/queue'],
  perms: ['ticket.create'],
  steps: [
    {
      target: 'queue-receive',
      route: '/queue',
      title: 'Nhận xe',
      body: 'Xe tới: bấm "Nhận xe", gõ biển số (khách cũ tự hiện tên, thẻ rửa còn lượt), chọn loại xe và các gói. Có thể giao thợ ngay hoặc để xe chờ.',
      side: 'bottom',
    },
    {
      target: 'queue-search',
      title: 'Tìm biển số',
      body: 'Gõ biển số rồi Enter để mở ngay phiếu của xe đang ở tiệm.',
      side: 'bottom',
    },
    {
      target: 'queue-tv',
      optional: true,
      title: 'Màn hình TV',
      body: 'Mở trên TV ở khu chờ: khách thấy xe mình đang ở bước nào và được gọi khi xe xong.',
      side: 'bottom',
    },
  ],
};

const work: TourDef = {
  id: 'work',
  title: 'Hàng chờ và làm dịch vụ',
  screen: 'Hàng chờ xe',
  summary: 'Xe theo từng bước, khoang trống, thợ trong ca, bấm xong rửa.',
  routes: ['/queue'],
  perms: ['rotation.view'],
  steps: [
    {
      target: 'queue-lanes',
      route: '/queue',
      title: 'Xe theo từng bước',
      body: 'Chờ rửa → Đang làm → Kiểm tra → Chờ giao. Mỗi thẻ là một xe, hiện số phút đã chờ. Bấm thẻ để mở phiếu: giao thợ, bắt đầu rửa, bấm xong rửa, kiểm tra đạt hoặc làm lại.',
      side: 'bottom',
    },
    {
      target: 'queue-bays',
      optional: true,
      title: 'Khoang rửa',
      body: 'Khoang nào đang có xe, khoang nào trống. Bắt đầu rửa thì chọn khoang.',
      side: 'bottom',
    },
    {
      target: 'queue-staff',
      optional: true,
      title: 'Thợ trong ca',
      body: 'Thợ vào ca, nghỉ, ra ca. Thứ tự gợi ý ai nhận xe kế tiếp theo xoay tua; người có quyền chỉnh được thứ tự.',
      side: 'left',
    },
  ],
};

const tickets: TourDef = {
  id: 'tickets',
  title: 'Phiếu xe, giao xe và thu tiền',
  screen: 'Phiếu xe',
  summary: 'Tra cứu phiếu, giao xe thu tiền, khiếu nại, xuất Excel.',
  routes: ['/tickets'],
  perms: ['ticket.create'],
  steps: [
    {
      target: 'tickets-filters',
      route: '/tickets',
      title: 'Lọc và tìm phiếu',
      body: 'Chọn khoảng ngày, trạng thái, hoặc gõ biển số, mã phiếu, tên, số điện thoại của khách.',
      side: 'bottom',
    },
    {
      target: 'tickets-list',
      title: 'Danh sách phiếu',
      body: 'Số phiếu, số xe đã giao và doanh thu của khoảng ngày đã chọn. Bấm một phiếu để mở.',
      side: 'top',
    },
    {
      title: 'Giao xe, thu tiền',
      body: 'Xe ở bước Chờ giao: mở phiếu, bấm "Giao xe, thu tiền". Trả bằng tiền mặt, chuyển khoản VietQR, thẻ ngân hàng hoặc trừ lượt thẻ rửa. Tiền mặt tự vào sổ quỹ, tiền công thợ được chốt theo phiếu.',
    },
  ],
};

const cards: TourDef = {
  id: 'cards',
  title: 'Thẻ rửa trả trước',
  screen: 'Thẻ rửa',
  summary: 'Bán thẻ theo biển số, trừ lượt khi giao xe, thẻ sắp hết hạn.',
  routes: ['/cards'],
  perms: ['card.sell'],
  steps: [
    {
      target: 'cards-sell',
      route: '/cards',
      title: 'Bán thẻ',
      body: 'Thẻ gắn với biển số: số lượt, gói áp dụng, hạn dùng. Khi giao xe, phiếu tự gợi ý trừ lượt thẻ.',
      side: 'left',
    },
    {
      target: 'cards-tabs',
      title: 'Theo dõi thẻ',
      body: 'Thẻ còn hiệu lực, sắp hết hạn hoặc hết lượt (để nhắc khách mua tiếp), đã hết hạn hoặc đã hủy.',
      side: 'bottom',
    },
  ],
};

const customers: TourDef = {
  id: 'customers',
  title: 'Khách hàng',
  screen: 'Khách hàng',
  summary: 'Tìm khách quen, ghi chú xe và thói quen, lịch sử phiếu, tổng chi tiêu.',
  routes: ['/customers'],
  perms: ['customer.manage'],
  steps: [
    {
      target: 'customers-search',
      route: '/customers',
      title: 'Tìm khách',
      body: 'Gõ số điện thoại hoặc tên để tìm khách quen. Gắn khách vào phiếu là không bắt buộc, nhưng có khách thì biết được số lần đến và tổng chi tiêu.',
      side: 'bottom',
    },
    {
      target: 'customers-add',
      title: 'Thêm khách',
      body: 'Nhập số điện thoại, tên và ghi chú như xe hay để đồ trong cốp, thích phủ bóng, gọi trước khi giao. Lúc nhận xe cũng thêm nhanh được ngay trên phiếu.',
      side: 'left',
    },
    {
      target: 'customers-list',
      optional: true,
      title: 'Danh sách khách',
      body: 'Số lần đến, tổng chi tiêu và lần gần nhất của từng khách. Bấm một dòng để xem lịch sử phiếu: biển số, gói đã làm, thợ làm, số tiền.',
      side: 'top',
    },
  ],
};

const supplies: TourDef = {
  id: 'supplies',
  title: 'Hóa chất, vật tư',
  screen: 'Vật tư',
  summary: 'Tồn kho nước rửa, dung dịch, khăn; nhập kho, xuất dùng, kiểm kê, cảnh báo sắp hết.',
  routes: ['/supplies'],
  perms: ['supply.use'],
  steps: [
    {
      target: 'supplies-list',
      route: '/supplies',
      title: 'Tồn kho vật tư',
      body: 'Mỗi dòng là một loại hóa chất hoặc vật tư: số tồn, mức tối thiểu, giá nhập gần nhất. Tồn xuống dưới mức tối thiểu thì hiện nhãn Sắp hết và dòng cảnh báo ở đầu màn.',
      side: 'top',
    },
    {
      target: 'supplies-add',
      optional: true,
      title: 'Thêm vật tư',
      body: 'Khai tên, đơn vị (lít, chai, cái) và mức tối thiểu để được nhắc nhập thêm trước khi hết.',
      side: 'left',
    },
    {
      title: 'Nhập, xuất dùng, kiểm kê',
      body: 'Nút trên từng dòng. Nhập kho: số lượng, đơn giá, có thể ghi luôn phiếu chi tiền mặt vào sổ quỹ. Xuất dùng: lượng lấy ra dùng trong ca. Kiểm kê: số đếm thực tế, bắt buộc ghi lý do. Nhập và kiểm kê cần quyền quản lý vật tư.',
    },
    {
      target: 'supplies-moves',
      title: 'Nhập xuất gần đây',
      body: 'Ai nhập, ai lấy dùng, bao nhiêu, lúc nào. Dùng để đối chiếu khi vật tư hao nhanh bất thường.',
      side: 'top',
    },
  ],
};

const cash: TourDef = {
  id: 'cash',
  title: 'Thu chi và kiểm két',
  screen: 'Thu chi',
  summary: 'Sổ quỹ tiền mặt, phiếu thu chi khác, kiểm két cuối ngày.',
  routes: ['/cash'],
  perms: ['cash.manage'],
  steps: [
    {
      target: 'cash-book',
      route: '/cash',
      title: 'Sổ quỹ tiền mặt',
      body: 'Tiền mặt của phiếu xe và thẻ rửa tự vào sổ quỹ. Tồn đầu, thu, chi và tồn cuối của từng ngày.',
      side: 'right',
    },
    {
      target: 'cash-entry',
      title: 'Phiếu thu, phiếu chi',
      body: 'Ghi các khoản khác: mua hóa chất, tiền điện nước, ứng lương bằng tiền mặt.',
      side: 'bottom',
    },
    {
      target: 'cash-count',
      title: 'Kiểm két',
      body: 'Cuối ngày đếm tiền thật trong két, phần mềm báo thừa hoặc thiếu so với sổ.',
      side: 'bottom',
    },
  ],
};

const reports: TourDef = {
  id: 'reports',
  title: 'Báo cáo',
  screen: 'Báo cáo',
  summary: 'Doanh thu, số xe, thời gian chờ và rửa, làm lại, xuất Excel.',
  routes: ['/dashboard'],
  perms: ['report.view'],
  steps: [
    {
      target: 'reports-period',
      route: '/dashboard',
      title: 'Chọn khoảng ngày',
      body: 'Báo cáo nằm ở màn Tổng quan: chọn hôm nay, tuần này, tháng này, tháng trước hoặc khoảng tùy ý.',
      side: 'bottom',
    },
    {
      target: 'reports-stats',
      optional: true,
      title: 'Số liệu tổng',
      body: 'Doanh thu, số xe đã giao, trung bình mỗi xe, lãi lỗ, thời gian chờ và rửa trung bình, số xe làm lại và khiếu nại. Bên dưới là doanh thu theo ngày, theo gói, theo thợ.',
      side: 'bottom',
    },
    {
      target: 'reports-export',
      title: 'Xuất Excel',
      body: 'Tải báo cáo về máy để gửi kế toán hoặc lưu trữ.',
      side: 'left',
    },
  ],
};

const payroll: TourDef = {
  id: 'payroll',
  title: 'Tiền công thợ',
  screen: 'Tiền công',
  summary: 'Tiền công theo phiếu, lương cứng, thưởng, phạt, tạm ứng, chốt kỳ.',
  routes: ['/payroll'],
  steps: [
    {
      target: 'payroll-period',
      route: '/payroll',
      title: 'Chọn kỳ',
      body: 'Chọn tháng hoặc khoảng ngày cần xem tiền công.',
      side: 'bottom',
    },
    {
      target: 'payroll-table',
      optional: true,
      title: 'Tiền công từng người',
      body: 'Còn nhận = tiền công theo phiếu + thưởng + lương cứng − phạt − tạm ứng. Tiền công của mỗi xe chia đều cho nhóm thợ làm xe đó. Thợ chỉ thấy tiền công của mình.',
      side: 'top',
    },
  ],
};

const appearance: TourDef = {
  id: 'appearance',
  title: 'Giao diện và ngôn ngữ',
  summary: 'Tiếng Việt / English, chế độ tối, màu chủ đạo, menu ngang hoặc dọc.',
  routes: ['/settings'],
  steps: [
    {
      target: 'lang-switch',
      route: '/settings',
      title: 'Ngôn ngữ',
      body: 'Đổi giữa tiếng Việt và English. Lưu riêng trên máy này.',
      side: 'bottom',
    },
    {
      target: 'settings-tabs',
      title: 'Giao diện',
      body: 'Tab "Giao diện & ngôn ngữ": chế độ sáng / tối, màu chủ đạo, màu nền menu, menu ngang hoặc dọc, bật tắt hướng dẫn.',
      side: 'bottom',
    },
    {
      target: 'settings-appearance',
      optional: true,
      title: 'Tùy chỉnh giao diện',
      body: 'Đổi xong áp dụng ngay, lưu riêng trên từng máy.',
      side: 'top',
    },
  ],
};

// Chưa có tour "Có gì mới": 0.1.0 là bản đầu tiên. Bản sau thêm TourDef với whatsNewVersion (xem docs/onboarding.md).
export const TOURS: TourDef[] = [welcome, shop, services, staff, receive, work, tickets, customers, cards, supplies, cash, reports, payroll, appearance];

/**
 * Hành trình đầy đủ theo đường đi của một chiếc xe trong tiệm rửa: cài đặt tiệm → gói dịch vụ, khoang → nhân viên
 * → nhận xe → hàng chờ, làm dịch vụ → phiếu xe (giao xe, thu tiền) → khách hàng → thẻ rửa → vật tư → thu chi → báo cáo
 * → tiền công.
 * Màn người dùng không có quyền thì tự bỏ qua (thợ rửa: Tổng quan → Hàng chờ xe → Tiền công).
 */
export const FULL_JOURNEY: JourneyDef = {
  id: 'journey-full',
  title: 'Hướng dẫn đầy đủ',
  summary: 'Đi lần lượt qua các màn chính, từ cài đặt tiệm, bảng giá, nhân viên tới nhận xe, rửa, giao xe thu tiền và xem báo cáo.',
  tourIds: ['welcome', 'shop', 'services', 'staff', 'receive', 'work', 'tickets', 'customers', 'cards', 'supplies', 'cash', 'reports', 'payroll'],
  autoStartRoles: ['owner'],
};
export const JOURNEYS: JourneyDef[] = [FULL_JOURNEY];

/** Checklist người mới (chỉ hiện cho chủ tiệm, xem CHECKLIST_PERM). */
export const CHECKLIST: ChecklistItemDef[] = [
  { id: 'shop-info', title: 'Điền thông tin tiệm', tourId: 'shop', fact: 'shopInfo' },
  { id: 'services', title: 'Lập gói dịch vụ và khoang rửa', tourId: 'services', fact: 'hasService' },
  { id: 'staff', title: 'Thêm thợ', tourId: 'staff', fact: 'hasStaff' },
  { id: 'first-ticket', title: 'Nhận chiếc xe đầu tiên', tourId: 'receive', fact: 'hasTicket' },
  { id: 'first-delivery', title: 'Giao xe, thu tiền lần đầu', tourId: 'tickets', fact: 'hasDelivered' },
  { id: 'payroll', title: 'Xem tiền công thợ', tourId: 'payroll', events: ['visit:/payroll'] },
];

/** Quyền cần có để thấy checklist người mới (chủ tiệm). */
export const CHECKLIST_PERM = 'settings.manage';
