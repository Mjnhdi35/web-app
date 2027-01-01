# 0035. Only software that may be open sourced with us and self-hosted for free

- Status: Accepted (2027-01-02). The rule is the owner's; the choices below were left to the agent
- The owner: "mục tiêu của tôi có thể mở open source và tự seft host free nên bạn lựa chọn phần mềm và thư viện hay công cụ đáp ứng yêu cầu đó nhé" (my goal is to be able to open source it and self-host it for free, so choose software, libraries and tools that meet that)

## Decision

A package, server or tool is chosen only when all of these hold:

1. Its licence is open source and lets anyone run it without paying, also for a business.
2. It does not decide the licence of this project. Permissive licences are preferred; anything else is named to the owner before it is added.
3. The product works without an account or a paid service of somebody else. Such a service may be offered as a choice.
4. PostgreSQL is the only server that must run. Every other one is optional.

## Choices

Licences were read from the npm registry on 2027-01-02. That is what the packages declare; it is not legal advice.

| For               | Choice                                 | Licence           | Remark                                                                      |
| ----------------- | -------------------------------------- | ----------------- | --------------------------------------------------------------------------- |
| Jobs              | A table in PostgreSQL (ADR 0034)       | -                 | No package                                                                  |
| Cache and notices | `@redis/client`, with Valkey as server | MIT, BSD-3-Clause | Optional. Fewer parts than `redis`, which adds four modules we do not call  |
| Mail              | `nodemailer`, any SMTP server          | MIT-0             | No dependencies. MIT-0 is added to the allowed list together with it        |
| Code editor       | `codemirror`                           | MIT               |                                                                             |
| Code people wrote | `isolated-vm` or `quickjs-emscripten`  | ISC, MIT          | Chosen by the trial in lot 11                                               |
| Pictures          | `sharp`                                | Apache-2.0        | Brings libvips under LGPL-3.0-or-later: the owner confirms it before lot 12 |
| Files             | The local disk, then the S3 protocol   | -                 | No cloud account is needed                                                  |
| Several processes | Any process manager                    | -                 | pm2 is AGPL-3.0: not a dependency, at most an example                       |

## Consequences

- `scripts/check-licenses.ts` keeps refusing what is not on its list.
- The project itself has no licence yet. Until the owner chooses one, others may read the code but have no permission to use it, so it is not open source.
