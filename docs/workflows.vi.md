# Kỹ năng Agent tích hợp & Quy trình SDLC (Workflows)

[English](workflows.md) | [Tiếng Việt](workflows.vi.md)

CodeVista tích hợp sẵn **26 kỹ năng kỹ thuật phần mềm (agent-skills)**, **5 subagent chuyên gia**, **10 lệnh slash SDLC**, **quy trình `/workflow` bán tự động** và **các cổng kiểm soát chất lượng viết bằng TypeScript thuần** — đóng gói 100% offline cho môi trường cách ly mạng (air-gapped) và mạng nội bộ doanh nghiệp.

> **Ghi nhận nguồn gốc (Upstream Attribution):** Bộ kỹ năng kỹ thuật và phương pháp quy trình SDLC tích hợp được phát triển dựa trên [`addyosmani/agent-skills`](https://github.com/addyosmani/agent-skills) phiên bản **`v0.6.19`** (giấy phép MIT License), đóng gói sẵn 100% offline và không tải bất kỳ tài nguyên nào qua mạng khi chạy.

---

## 1. Danh mục 26 kỹ năng tích hợp (Built-in Skills)

Các kỹ năng được phân nhóm theo giai đoạn SDLC. Những kỹ năng có dấu **Compact** (`★`) thuộc nhóm **10 kỹ năng cốt lõi** được kích hoạt khi `workflows.profile` đặt là `"compact"`; chế độ `"full"` kích hoạt toàn bộ 26 kỹ năng.

| Giai đoạn | Mã kỹ năng (Skill ID) | Compact | Mục đích |
| --- | --- | :---: | --- |
| **Điều phối (Meta)** | `using-agent-skills` | ★ | Định tuyến yêu cầu tới đúng kỹ năng theo giai đoạn và áp dụng quy tắc vận hành chung. |
| **Định nghĩa (Define)** | `idea-refine` | | Khám phá phân kỳ/hội tụ để chuyển ý tưởng mơ hồ thành đề xuất rõ ràng. |
| **Định nghĩa (Define)** | `spec-driven-development` | ★ | Viết tài liệu đặc tả có cấu trúc và tiêu chí nghiệm thu trước khi lập trình. |
| **Định nghĩa (Define)** | `source-driven-development` | | Căn cứ quyết định triển khai trên tài liệu cục bộ, schema và `.codevista/sdd-cache/`. |
| **Định nghĩa (Define)** | `doubt-driven-development` | | Phản biện kỹ thuật trước khi chốt các quyết định quan trọng hoặc khó đảo ngược. |
| **Lập kế hoạch (Plan)** | `planning-and-task-breakdown` | ★ | Chia nhỏ đặc tả thành các tác vụ có thứ tự và kiểm chứng được. |
| **Lập kế hoạch (Plan)** | `api-and-interface-design` | | Thiết kế API ổn định, hợp đồng kiểu dữ liệu và ranh giới module rõ ràng. |
| **Xây dựng (Build)** | `context-engineering` | | Tổ chức ngữ cảnh workspace, `CONSTRAINTS.md` và bộ nhớ đệm cục bộ hiệu quả. |
| **Xây dựng (Build)** | `incremental-implementation` | ★ | Triển khai thay đổi đa tệp theo từng bước nhỏ, luôn kiểm chứng sau mỗi bước. |
| **Xây dựng (Build)** | `test-driven-development` | ★ | Áp dụng kỷ luật TDD (Red-Green-Refactor) và bằng chứng kiểm thử hồi quy. |
| **Xây dựng (Build)** | `debugging-and-error-recovery` | ★ | Phân tích nguyên nhân gốc có hệ thống thay vì sửa thử sai. |
| **Xây dựng (Build)** | `frontend-ui-engineering` | | Xây dựng giao diện người dùng đạt chuẩn sản xuất, đáp ứng tốt và dễ truy cập. |
| **Xây dựng (Build)** | `frontend-design` | | Định hướng thiết kế thị giác, kiểu chữ và bố cục có chủ đích. |
| **Xây dựng (Build)** | `database-and-migrations` | | Thiết kế thay đổi lược đồ cơ sở dữ liệu và chuyển đổi an toàn (expand/contract). |
| **Kiểm chứng & Rà soát** | `code-review-and-quality` | ★ | Đánh giá đa chiều về độ đúng đắn, khả năng bảo trì và rủi ro trước khi gộp mã. |
| **Kiểm chứng & Rà soát** | `code-simplification` | ★ | Tái cấu trúc mã nguồn cho rõ ràng hơn mà không thay đổi hành vi chạy thực tế. |
| **Kiểm chứng & Rà soát** | `security-and-hardening` | ★ | Tăng cường bảo mật theo OWASP, kiểm tra đầu vào, phân quyền và vệ sinh bí mật. |
| **Kiểm chứng & Rà soát** | `performance-optimization` | | Đo đạc và tối ưu hiệu năng frontend, backend, truy vấn CSDL và Core Web Vitals. |
| **Kiểm chứng & Rà soát** | `accessibility-auditing` | | Kiểm tra khả năng truy cập WCAG kết hợp tự động và thủ công. |
| **Kiểm chứng & Rà soát** | `browser-testing-with-devtools` | | Xác minh giao diện trực tiếp và chẩn đoán trên trình duyệt cục bộ. |
| **Phát hành & Bảo trì** | `git-workflow-and-versioning` | ★ | Quy chuẩn nhánh, commit nguyên tử, đánh phiên bản ngữ nghĩa và changelog. |
| **Phát hành & Bảo trì** | `ci-cd-and-automation` | | Tự động hóa cổng kiểm soát chất lượng CI, chạy test và quy trình triển khai. |
| **Phát hành & Bảo trì** | `documentation-and-adrs` | | Ghi nhận quyết định kiến trúc (ADR) và duy trì tài liệu kỹ thuật đồng bộ. |
| **Phát hành & Bảo trì** | `observability-and-instrumentation` | | Bổ sung ghi log có cấu trúc, chỉ số đo lường, truy vết và cảnh báo hữu ích. |
| **Phát hành & Bảo trì** | `shipping-and-launch` | | Danh mục kiểm tra trước phát hành, triển khai theo giai đoạn và phương án hoàn tác. |
| **Phát hành & Bảo trì** | `deprecation-and-migration` | | Loại bỏ an toàn mã cũ, API lỗi thời và lên kế hoạch chuyển đổi có kiểm soát. |

---

## 2. 5 Subagent chuyên gia & Cơ chế phối hợp

CodeVista phối hợp **5 subagent chuyên gia** cùng 4 agent cốt lõi (`build`, `plan`, `general`, `explore`):

| Subagent chuyên gia | Trọng tâm chuyên môn | Phối hợp với |
| --- | --- | --- |
| `code-reviewer` | Rà soát diff đa chiều, chất lượng mã, biên lỗi và mức độ sẵn sàng gộp PR | `build`, `plan` |
| `security-auditor` | Kiểm tra bảo mật OWASP, quét bí mật, kiểm tra đầu vào và ranh giới xác thực | `build`, `explore` |
| `test-engineer` | Viết bộ test TDD, phủ trường hợp biên, test hồi quy và xử lý test không ổn định | `build`, `general` |
| `accessibility-auditor` | Kiểm tra tuân thủ WCAG, điều hướng bàn phím, ngữ nghĩa ARIA và độ tương phản | `build`, `explore` |
| `web-performance-auditor` | Đánh giá kích thước gói tin, điểm nghẽn render, tải lười và Core Web Vitals | `build`, `explore` |

**Cách phối hợp trong phiên làm việc:**
- **`plan`** phối hợp với `explore`, `security-auditor` và `code-reviewer` ở giai đoạn viết đặc tả và chia tác vụ trước khi chỉnh sửa mã nguồn.
- **`build`** triển khai từng bước và ủy quyền kiểm chứng cho `test-engineer`, `code-reviewer`, `security-auditor`, `accessibility-auditor` và `web-performance-auditor`.
- **`general`** đảm nhận các tác vụ nghiên cứu liên miền, tài liệu và bảo trì cùng các subagent chuyên gia.
- **`explore`** thực hiện khảo sát mã nguồn ở chế độ chỉ đọc nhanh chóng để cung cấp ngữ cảnh chính xác cho các đợt rà soát.

---

## 3. Lệnh Slash SDLC & Quy trình `/workflow`

### 10 nhóm lệnh Slash SDLC

| Lệnh | Giai đoạn | Mô tả |
| --- | --- | --- |
| `/spec [mô tả]` | Định nghĩa | Soạn thảo hoặc hoàn thiện đặc tả có cấu trúc trước khi viết mã. |
| `/planning` | Lập kế hoạch | Chia đặc tả hiện tại thành danh sách tác vụ có thứ tự và kiểm thử được. |
| `/constraints` | Định nghĩa / Kế hoạch | Xem hoặc cập nhật các ràng buộc kỹ thuật trong `CONSTRAINTS.md`. |
| `/build` | Xây dựng | Triển khai tác vụ tiếp theo theo từng bước kèm xác minh. |
| `/build auto` | Xây dựng | Thực thi tự động các tác vụ đã lập kế hoạch kèm cổng kiểm tra liên tục. |
| `/test` | Xây dựng / Kiểm chứng | Viết hoặc chạy kiểm thử đơn vị và tích hợp theo quy trình TDD. |
| `/review` | Rà soát | Đánh giá đa chiều chất lượng mã nguồn và bảo mật trên các thay đổi hiện tại. |
| `/code-simplify` | Rà soát | Tinh gọn các thay đổi gần đây cho dễ đọc mà không thay đổi hành vi. |
| `/a11y` | Rà soát | Kiểm tra khả năng truy cập WCAG trên các thành phần giao diện. |
| `/webperf` | Rà soát | Đánh giá hiệu năng web và khả năng hiển thị frontend. |
| `/ship` | Phát hành | Chạy các cổng kiểm soát trước phát hành, xác minh và danh mục bàn giao. |

### Quy trình `/workflow` bán tự động

Điều phối toàn bộ quy trình nhiều giai đoạn với các điểm dừng phê duyệt:

- `/workflow feature <mô tả>` — Quy trình phát triển tính năng trọn gói (`spec` → `planning` → `build` → `test` → `review` → `ship`).
- `/workflow bugfix <mô tả>` — Tìm nguyên nhân gốc → viết test chống tái diễn → sửa tối thiểu → rà soát.
- `/workflow maintain` — Rà soát vệ sinh mã ở chế độ chỉ đọc: bảo mật, ứng viên tinh gọn mã và khoảng trống kiểm thử.
- `/workflow migrate <phạm vi>` — Lập kế hoạch chuyển đổi từng bước, kiểm chứng và triển khai có kiểm soát.
- `/workflow approve` — Phê duyệt điểm dừng hiện tại (chế độ `semi-auto` hoặc `step`) để chuyển sang giai đoạn tiếp theo.
- `/workflow status` — Xem giai đoạn đang chạy, các kiểm tra đã hoàn tất và điểm dừng chờ duyệt.
- `/workflow pause` — Tạm dừng quy trình an toàn tại ranh giới bước tiếp theo.
- `/workflow resume` — Tiếp tục quy trình đang tạm dừng từ điểm lưu trước đó.
- `/workflow abort` — Hủy quy trình hiện tại mà không áp dụng các bước chưa được phê duyệt.

---

## 4. Cấu hình trong `codevista.json`

Tùy chỉnh hồ sơ kỹ năng, chế độ phê duyệt, cổng kiểm soát và ngôn ngữ đầu ra trong khóa `workflows` của tệp `codevista.json` (hoặc `codevista.jsonc`):

```jsonc
{
  "workflows": {
    "profile": "full",            // "full" (26 kỹ năng) | "compact" (10 kỹ năng cốt lõi) | "off"
    "approvalMode": "semi-auto",  // "semi-auto" | "step" | "auto"
    "secretScan": true,           // Bật bộ quét bí mật offline tích hợp
    "simplifyIgnore": ".simplifyignore",
    "sddCache": ".codevista/sdd-cache",
    "outputLocale": "vi",         // "en" | "vi"
    "disabledSkills": [],         // Danh sách mã kỹ năng cần tắt (tùy chọn)
    "disabledAgents": []          // Danh sách subagent chuyên gia cần tắt (tùy chọn)
  }
}
```

- **`profile`:** Chọn `"compact"` cho mô hình cục bộ có cửa sổ ngữ cảnh nhỏ (tải 10 kỹ năng cốt lõi), `"full"` cho đủ 26 kỹ năng, hoặc `"off"` để tắt bộ kỹ năng tích hợp.
- **`approvalMode`:** `"semi-auto"` dừng xin phê duyệt tại các cổng chính (đặc tả/kế hoạch/phát hành), `"step"` dừng sau mỗi giai đoạn, và `"auto"` chạy xuyên suốt không dừng thủ công.
- **`disabledSkills` / `disabledAgents`:** Tắt chọn lọc từng kỹ năng hoặc subagent theo dự án mà không cần tắt toàn bộ hồ sơ.

---

## 5. Cổng kiểm soát chất lượng Offline & Tệp cấu hình Workspace

CodeVista cung cấp **các cổng kiểm soát viết bằng TypeScript thuần** hoạt động hoàn toàn offline:

```bash
# Chạy các cổng kiểm soát offline cục bộ
codevista gate --secrets --semgrep --axe
```

- **`--secrets`:** Quét tệp đã stage hoặc toàn bộ workspace để phát hiện token, khóa bí mật và thông tin xác thực ghi cứng. Có thể đánh dấu ngoại lệ đã xác minh trên từng dòng bằng `# codevista-secret-allow` (hoặc `// codevista-secret-allow`).
- **`--semgrep`:** Chạy phân tích tĩnh cục bộ bằng bộ luật/tệp thực thi Semgrep cài sẵn (hoàn toàn offline, không tải luật từ mạng).
- **`--axe`:** Chạy kiểm tra khả năng truy cập WCAG cục bộ trên các bản dựng HTML/UI.
- **`CONSTRAINTS.md`:** Tệp ràng buộc kiến trúc và vận hành cấp kho mã được `/constraints`, `/spec`, `/build` và `/review` tuân thủ tự động.
- **`.simplifyignore`:** Danh sách mẫu glob (cú pháp giống `.gitignore`) loại trừ khỏi `/code-simplify` và các lượt kiểm tra bảo trì (ví dụ mã tự sinh hoặc thư viện đóng gói sẵn).
- **`.codevista/sdd-cache/`:** Thư mục đệm cục bộ lưu đặc tả, tài liệu kiến trúc và bản chụp tài liệu kỹ thuật nội bộ cho `source-driven-development`.

---

## 6. Lịch bảo trì định kỳ chỉ đọc (Opt-in Cron Presets)

Các lịch bảo trì định kỳ **tắt mặc định** và hoạt động ở chế độ **chỉ đọc (read-only)** — chỉ tổng hợp báo cáo phát hiện mà không tự sửa mã nguồn hay tạo commit:

| Mã lịch (Preset ID) | Chu kỳ | Phạm vi kiểm tra |
| --- | --- | --- |
| `weekly-security-audit` | Hàng tuần | Chạy `security-auditor` và các kiểm tra bí mật/phân tích tĩnh trên workspace. |
| `weekly-code-hygiene` | Hàng tuần | Phát hiện điểm nóng độ phức tạp và gợi ý tinh gọn mã (tôn trọng `.simplifyignore`). |
| `weekly-test-coverage` | Hàng tuần | Rà soát các module thiếu kiểm thử và test hồi quy không ổn định. |
| `monthly-deprecation-check` | Hàng tháng | Cảnh báo API nội bộ lỗi thời, export không dùng và các hạng mục cần chuyển đổi. |

Xem danh sách các preset từ TUI (`/workflow automations list`) hoặc CLI (`codevista workflow presets`).

---

## 7. Lệnh CLI & Tích hợp VS Code

### Lệnh CLI phụ trợ

```bash
codevista skills list              # Liệt kê kỹ năng tích hợp và trạng thái hồ sơ hiện tại
codevista gate --secrets           # Chạy cổng kiểm soát offline (hỗ trợ --secrets, --semgrep, --axe)
codevista workflow presets         # Liệt kê các lịch bảo trì định kỳ opt-in
```

### Tiện ích mở rộng VS Code

Mở Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) và chọn **`CodeVista: Chạy quy trình (Workflow)...`** (`codevista.runWorkflow`), hoặc nhấn nút **Chạy quy trình** (`▶`) trên thanh tiêu đề thanh bên CodeVista.

- Chọn nhanh một trong **18 quy trình `/workflow` và lệnh SDLC** từ hộp thoại QuickPick đã được bản địa hóa (Tiếng Việt / Tiếng Anh).
- Các lệnh cần mô tả đầu vào (`/workflow feature`, `/workflow bugfix`, `/workflow migrate`, `/spec`) sẽ hiển thị ô nhập ngắn và tự động gửi lệnh slash hoàn chỉnh vào terminal CodeVista đang hoạt động (tự mở terminal mới nếu chưa mở).

---

## 8. Vận hành nội bộ & Môi trường cách ly mạng (Air-Gap)

Các quy trình của CodeVista được thiết kế riêng cho môi trường air-gapped và mạng doanh nghiệp hạn chế kết nối ngoài:

- **Không dùng `webfetch` / `websearch`:** Bộ kỹ năng và subagent tích hợp không bao giờ tìm kiếm hoặc tải URL từ internet công cộng.
- **Ưu tiên ngữ cảnh cục bộ:** `source-driven-development` và các subagent chuyên gia đọc tài liệu trong kho mã, `CONSTRAINTS.md`, `.codevista/sdd-cache/` và các máy chủ MCP nội bộ đã được cấp phép rõ ràng (`network.allowedHosts` / `CODEVISTA_ALLOWED_HOSTS`).
- **Đóng gói sẵn 100%:** Toàn bộ 26 kỹ năng, 5 prompt subagent chuyên gia, định nghĩa lệnh slash và bộ quy tắc cổng kiểm soát TypeScript đều nằm sẵn trong tệp thực thi offline và gói cài đặt VSIX.
