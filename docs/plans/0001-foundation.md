# Kế hoạch: nền móng cấu hình, ràng buộc và quy trình cho agent

## Context

Dự án là headless backend mã nguồn mở (tự host hoặc dùng cloud của bạn), stack theo ADR 0001 đã chấp nhận. Bạn sẽ dùng nhiều agent làm "công nhân", nên cần chốt trước cách làm việc, ràng buộc kỹ thuật và cách tiết kiệm token. Repo hiện chỉ có tài liệu, `main` đã push.

## 1. Bài học từ các nền tảng khác (đọc ngày 2026-12-24)

| Nền tảng  | Đáng học                                                                  | Cần tránh hoặc lưu ý                                                                                        |
| --------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Directus  | Schema nằm trong database, tạo REST và GraphQL tự động, quyền theo policy | Giấy phép MSCL (source-available, cấm dùng cạnh tranh): **không sao chép mã**. Không hỗ trợ khóa chính ghép |
| Strapi 5  | Dùng Knex, plugin mở rộng route/service, export/transfer giữa môi trường  | Schema sync **xóa bảng/cột không cảnh báo**. Migration còn experimental, không có down. Không hỗ trợ NoSQL  |
| Payload 3 | Một adapter cho cả MongoDB và SQL, migration là file trong repo           | Gắn chặt Next.js. Chế độ "push" lúc dev xung đột với migration                                              |

Chưa xác minh: lý do Strapi bỏ MongoDB, điều khoản Enterprise của Strapi.

## 2. Ràng buộc kỹ thuật (ghi vào tài liệu, agent phải cảnh báo khi chạm tới)

1. Phần lõi không import Knex hay kiểu SQL; chỉ adapter được dùng.
2. Adapter khai báo khả năng (transaction, join, DDL). Lõi không giả định database nào cũng có đủ.
3. Không tự động đổi schema khi khởi động. Thay đổi phá hủy phải có kế hoạch xem trước và xác nhận.
4. Migration là file có phiên bản, chạy bằng lệnh riêng, sao lưu trước khi chạy trên production.
5. Self-host và cloud chung mã nguồn; cấu hình qua biến môi trường, kiểm tra khi khởi động, thiếu thì dừng.
6. Repo public: không secret, không giá trị env trong diff và log.
7. Chưa có LICENSE nghĩa là người khác chưa được phép dùng lại mã. Phải chốt trước khi nhận đóng góp hoặc công bố.

## 3. Quy trình cho agent

**Vai trò**

- Phiên chính: lập kế hoạch, giao việc, viết mã, kiểm tra kết quả.
- `.claude/agents/explorer.md`: `model: haiku`, chỉ đọc, tìm mã và tóm tắt.
- `.claude/agents/reviewer.md`: chỉ đọc, context mới, soát diff theo ràng buộc ở mục 2.
- Thêm "công nhân" viết mã khi có hai phần việc độc lập thật sự. Mỗi lúc chỉ một agent ghi file, không dùng worktree.
- Chưa dùng agent teams: còn experimental và tốn token hơn nhiều.

**Vòng làm việc**

1. Việc lớn hoặc đổi kiến trúc: plan mode, lưu bản đã duyệt vào `docs/plans/`, ADR `Proposed` nếu đổi kiến trúc.
2. Phiếu giao việc cho agent: mục tiêu, file được chạm, ràng buộc, lệnh kiểm chứng, định dạng báo cáo ngắn.
3. Test trước, làm lát nhỏ, kiểm tra theo thứ tự format → lint → typecheck → test → build.
4. Reviewer soát khi diff chạm lõi, adapter, auth hoặc migration.

**Tiết kiệm token**

- `CLAUDE.md` gốc ≤40 dòng, mỗi app ≤80 dòng.
- Rule không có `paths:` luôn được nạp, nên giữ ngắn. Rule riêng cho vùng mã thì dùng `paths:`.
- Chỉ tạo skill khi việc đã lặp lại.
- Tìm bằng `rg`, đọc đúng đoạn; output dài ghi ra file log.
- Chỉ gọi agent phụ khi kết quả ngắn hơn nhiều so với phần phải đọc.

**Cảnh báo**
Trước mỗi việc có rủi ro (mất dữ liệu, khó đảo ngược, phá ràng buộc, công bố ra ngoài), agent nói rõ: việc gì, hậu quả, cách hoàn tác, rồi chờ đồng ý.

**Giới hạn của rào chắn**
`deny`/`ask` theo mẫu lệnh và hook có thể bị lách, không phải ranh giới bảo mật. Lớp chặn thật là CI và ruleset trên GitHub (bạn bật sau khi có tên job).

## 4. Giai đoạn 1: các bước (nhánh `chore/phase-1-foundation`)

| #   | Mục tiêu                                                         | File                                                                                                                           | Kiểm chứng                           |
| --- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| 1   | Lưu kế hoạch, ghi quy trình                                      | `docs/plans/0001-foundation.md`, `docs/adr/0002-workflow.md`                                                                   | đọc diff                             |
| 2   | Workspace, TypeScript 6.0 strict ESM, Node 26.13.1, pnpm 12.26.0 | `package.json`, `pnpm-workspace.yaml`, lockfile, `tsconfig*.json`, `.nvmrc`                                                    | `pnpm install`, `pnpm run typecheck` |
| 3   | ESLint, Prettier, Vitest                                         | file cấu hình ở gốc                                                                                                            | `format:check`, `lint`               |
| 4   | `apps/api` Express 5, `GET /health`, viết test trước             | `apps/api/**`                                                                                                                  | test fail rồi pass; chạy bản `dist/` |
| 5   | CI: job `verify` và `commit-messages`                            | `.github/workflows/ci.yml`, `scripts/*`                                                                                        | test cho script                      |
| 6   | Quyền `ask`/`deny`, attribution rỗng, hook chặn attribution      | `.claude/settings.json`, `.claude/hooks/*`                                                                                     | test hook bằng JSON mẫu              |
| 7   | Tài liệu, rules, hai agent                                       | `CLAUDE.md`, `apps/api/CLAUDE.md`, `.claude/rules/{git,dependencies,workflow}.md`, `.claude/agents/*`, `README.md` (tiếng Anh) | đếm dòng; mỗi rule có dòng kiểm tra  |
| 8   | Push nhánh, mở PR, chờ CI                                        |                                                                                                                                | CI xanh; **không merge**             |

Lưu ý:

- Không tự thêm `permissions.allow` (tự nới quyền của mình); tôi đưa đoạn JSON để bạn dán.
- Hook dùng matcher `Bash|PowerShell`.
- Giữ lịch sử commit hiện có, không viết lại thành `chore: initial commit`.
- Docker Compose làm khi có tính năng ghi dữ liệu.

Duyệt kế hoạch là đồng ý cho tôi thêm các gói dev và Express, sửa `.claude/settings.json`, commit, push nhánh lên repo public và mở PR.

## 5. Sau Giai đoạn 1: ADR cần chốt, theo thứ tự

1. **0003 Nguồn chuẩn của content schema** (database, file code, hay lai). Nghiêng về: database lúc chạy, xuất được snapshot có phiên bản.
2. **0004 Giấy phép.**
3. **0005 Hợp đồng adapter database.**
4. **0006 Auth và quyền.**
5. **0007 Vận hành và cloud:** tách khách hàng, sao lưu, nâng cấp, quan sát hệ thống.

## Báo cáo khi xong

Lệnh đã chạy, mã thoát, số test pass/fail, link PR, những gì chưa chạy và lý do.
