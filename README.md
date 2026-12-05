# Dashboard Hạ tầng Hà Nội & TP.HCM

Prototype (đợt 1) chạy dưới dạng artifact claude.ai: https://claude.ai/artifact/6rxHf2UDFVuawfeWL1KsyE (slug `2f7735bf-b393-41ba-ba80-3622883e0f35`). Đặc tả: [SPEC.md](SPEC.md).

## Cấu trúc
- `index.html`, `src/app.js` — giao diện: bản đồ (MapLibre GL), danh sách, Gantt, phân tích, form cập nhật, hàng chờ duyệt.
- `tiles/` — bản đồ nền Protomaps (OpenStreetMap) cắt theo thành phố, zoom tối đa 14 (~28 MB/thành phố, bản build 20261203). Artifact không tải được tile từ máy chủ ngoài và không phục vụ file `.pmtiles`/`.pbf`, nên `tools/pack-tiles.ps1` đóng gói thành `tiles/{city}-{i}.txt` (base64, 3 phần/thành phố) + `tiles/tiles.json`, và phông vào `assets/fonts.json`. Không commit; tạo lại bằng `tools/build-tiles.ps1` (gọi luôn pack-tiles). `assets/fonts/`, `assets/sprites/` — phông Noto Sans (dải tiếng Việt) và sprite của bản đồ nền.
- `src/core.js` — logic thuần (khoảng cách, phân tầng liên kết, trễ tiến độ, overlay, bộ lọc, tổng hợp). Test: `tests/core.test.js`.
- `data/infra.json`, `data/re.json`, `data/sources.json` — dữ liệu nền chốt 05/12/2026. `chk` = trường lấy từ kiến thức nền, chưa xác minh nguồn.
- `data/geo-*.json` — hình học tuyến và ranh giới từ OpenStreetMap, tạo bằng `tools/build-geo.ps1` từ dữ liệu thô trong `raw/` (không commit).

## Lệnh
- Test logic: `powershell -File tools/test.ps1` (Edge headless).
- Smoke test giao diện: `powershell -File tools/smoke.ps1 -Hash map|list|time|ana`.

## Dữ liệu sống (DB của artifact)
| Đường dẫn | Nội dung |
|---|---|
| `updates/{infraId}` | Chỉ các trường đã thay đổi so với dữ liệu nền (+ `updatedAt`, `updatedBy`); `null` = xóa giá trị |
| `reupdates/{reId}` | `benefit` (`cao`/`trung_binh`/`thap`), `benefitNote` |
| `history/{auto}` | `{pid, kind, changes:[{f,from,to}], by, at, via}` |
| `proposals/{id}` | Đề xuất chờ duyệt (xem dưới) |

### Định dạng đề xuất (quét tin hằng tuần)
```json
{"pid":"hn-vd4","kind":"infra","state":"pending","at":"<ISO>","by":"claude",
 "changes":{"pBuild":24.69,"end":"2027-12"},
 "summary":"…","srcUrl":"https://…","srcTitle":"Nguồn – ngày"}
```
Trường được phép: `status, pBuild, pDisb, pGpmb, start, end (YYYY-MM), capital (tỷ đồng), note`. Nguồn chỉ lấy từ cơ quan Nhà nước hoặc VnExpress, Dân trí, Tiền Phong, CafeF.

## Đợt 2
Bổ sung layer Nhỏ (nhóm B/C trong KH ĐTC 2026–2030, ≥ 500 tỷ hoặc trong 3 km quanh BĐS mục tiêu) vào `data/infra.json` với `"layer":"nho"`.
