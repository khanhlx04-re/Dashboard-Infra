# Dashboard Hạ tầng Hà Nội & TP.HCM — Đặc tả (chốt 05/12/2026)

## Mục đích & hình thức
- Phân tích nội bộ + tracking thường xuyên + trình bày lãnh đạo ngân hàng.
- Giai đoạn 1: prototype artifact claude.ai. Giai đoạn 2: web app React + Vite (dữ liệu chuyển qua JSON).
- Giao diện tiếng Việt.

## Dữ liệu
- Nguồn ưu tiên: Chính phủ, Bộ (XD, GTVT cũ, TC, KH&ĐT cũ), UBND/HĐND, Ban QLDA, MAUR → báo chí chỉ VnExpress, Dân trí, Tiền Phong, CafeF.
- Mỗi trường có nguồn + ngày; ô chưa có số để trống, không ước tính.
- Baseline nghiên cứu nằm trong `data/*.json`; cập nhật sau đó lưu ở DB của artifact (overlay):
  - `updates/{projectId}`: giá trị mới nhất do người sửa.
  - `history/{autoId}`: mỗi lần lưu (ai, lúc nào, giá trị cũ → mới).
  - `proposals/{autoId}`: đề xuất từ Claude quét tin hàng tuần, chờ Duyệt/Bỏ.
- Quyền: Contributor/Editor sửa & duyệt; viewer chỉ xem. Xuất dữ liệu: nút Copy JSON.

## Phạm vi
- Hà Nội (gồm dự án liên vùng: VĐ4, sân bay Gia Bình, cầu nối Hưng Yên/Bắc Ninh) và TP.HCM địa giới mới (gồm Bình Dương, BR-VT cũ).
- Tương lai đến quy hoạch 2045/2065. Trạng thái: `thi_cong` · `chu_truong` · `quy_hoach` · `hoan_thanh`.
- Layer **Trọng điểm**: quan trọng quốc gia / nhóm A / danh mục trọng điểm TP.
- Layer **Nhỏ**: nhóm B/C trong KH ĐTC 2026–2030, ≥ 500 tỷ hoặc trong 3km quanh BĐS mục tiêu.
- 11 loại: duong_sat_do_thi, duong_sat_quoc_gia, vanh_dai, cao_toc, cau, nut_giao, duong_noi_do, san_bay, cang, ben_xe_tod, khac.

## Chỉ số hạ tầng
- % khối lượng thi công (chính), % giải ngân, % GPMB.
- Mốc khởi công, hoàn thành ban đầu, hoàn thành hiện tại + lịch sử điều chỉnh; vốn ban đầu/điều chỉnh.
- Cờ chậm > 12 tháng.

## BĐS
- 4 nhóm: Vingroup/Vinhomes, Masterise, Sun Group, Đại Quang Minh (Thaco) — gồm pháp nhân/SPV.
- Trường: tên, pháp nhân CĐT + quan hệ, vị trí, quy mô (ha), loại hình, trạng thái.
- Liên kết theo khoảng cách: ≤1km trực tiếp, 1–3km gián tiếp (slider chỉnh được). Metro tính theo ga, đường tính theo tuyến.
- Mức hưởng lợi: analyst tự nhập.

## Giao diện
- Bản đồ vector tự vẽ (không tiles ngoài), nền tối. Tuyến quy hoạch nét đứt, ghi "gần đúng".
- Hover: tooltip (tên, loại, trạng thái, % thi công, hoàn thành, vốn). Click: panel chi tiết bên phải.
- Thanh trên: HN/TP.HCM, KPI. Tab: Bản đồ · Danh sách · Timeline (Gantt) · Phân tích (lịch hoàn thành theo năm, vốn theo loại & TP, ma trận hạ tầng × BĐS). Bộ lọc đồng bộ.

## Triển khai
- Đợt 1: toàn bộ Trọng điểm 2 TP + BĐS 4 nhóm + đủ tính năng.
- Đợt 2: layer Nhỏ.
