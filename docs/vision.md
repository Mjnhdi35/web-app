# Vision and direction

- Status: Accepted by the owner on 2027-01-01, except "One program first, services when needed", which was added after that and is Proposed.
- The owner's words are quoted.
- It says where the project goes and how to decide. What to build next is in `docs/plans/`. It holds no dates.

## In one sentence

**One person with an idea can build, run and keep changing any software product, on every device its users have, on a platform they own.**

Not a website builder, and not only a back end: the place where a product is described once, put together, extended and operated, and from which it reaches the web, the phone and whatever comes next.

## What the owner asked for

- "ta đang dần mô tả lại toàn bộ nghành phần mềm ... có thể dựng bất kỳ web nào làm bất kỳ thứ gì mà không có sự giới hạn" (we are gradually describing the whole software industry; any web system, for anything, without limit)
- "ta mong muốn nó vận hành cầu kỳ hơn" (it should do more elaborate work than WordPress, Strapi or Directus): social media, video, music, forums, chat, blogs, donations, gateways and many more
- "ta sẽ có step, hooks, workflow, plugin, extention" and a code editor, so that people can do more and be more creative
- "Ta sẽ không cố biến dự án thành thứ ngôn ngữ riêng vì ta hướng đến tiện ích cho người dùng, sự tiện lợi của phần mềm" (not a language of its own; usefulness and convenience)
- "Tôi phải tự host được dự án, tự vận hành thì tôi mới dùng chính dự án làm cloud cho khách dùng được" (host and operate it first, then use the project itself as the cloud)

- "Xa hơn như vậy. Ví dụ tôi dựng web nhắn tin, và biến nó thành app cho mobile" (further than that: for example, I build a messaging site and turn it into a mobile app)

## The belief behind it

Most software products are made of the same parts: things to keep, people, permissions, files, events, pages, money, messages. Today each product builds them again, or joins many services that do not know each other.

If each part is made once, describes itself and understands the others, then building a product becomes choosing and joining parts, and writing code only for what makes the product its own.

And a product is never finished. So the harder half is not building it but **changing it while people use it**. That is where this project already starts from: a change is shown before it runs, and loses no data without saying so.

## Who it serves

| Person             | Wants                                            | Gets                                                      |
| ------------------ | ------------------------------------------------ | --------------------------------------------------------- |
| Builder (admin)    | To turn an idea into something that runs         | Screens that lead from a table to a living product        |
| Developer          | To add what is missing without fighting a system | Steps, hooks and plugins in TypeScript, and the whole API |
| Editor or operator | To do daily work                                 | Lists, forms and tools shaped for their role              |
| End user           | To use the product, on the device at hand        | A website or an app; they never see this project          |
| Owner of a host    | To run it for others                             | The same software, many installations                     |

## Three ways to make something

Everyone starts at the first and goes on only when they want to. Each lower way produces things the way above can use.

| Way         | How                                                | Example                                             |
| ----------- | -------------------------------------------------- | --------------------------------------------------- |
| **Choose**  | Pick and fill in                                   | A table of members, a price column, who may read it |
| **Compose** | Join finished parts                                | When someone donates, thank them and add to a total |
| **Write**   | JavaScript, HTML and CSS in an editor, or a plugin | A ranking formula; a new page; a payment provider   |

What is written becomes a part with a name, inputs and a result, so the next person only chooses it. This is how the limit moves: **each missing ability is added once, then everybody has it.**

## What it is made of

```text
            Products people build: any kind
  ------------------------------------------------------
  Blueprints    whole systems as a starting point
  Plugins       abilities switched on when needed
  ------------------------------------------------------
  Core          data, relations, people, access, API,
                events, jobs, files, pages, editor
  ------------------------------------------------------
  Adapters      database, storage, mail: replaceable
```

- **Core**: what almost every product needs, and what parts need to work together. Kept small.
- **Plugins**: what only some need: realtime, payment, media processing, search, metering. A blog does not carry video.
- **Blueprints**: a described system somebody can take and change. It is the same file as the snapshot of ADR 0028, so moving a system between servers and sharing it are one ability.

The core never knows an industry. `product`, `song` and `channel` are words of the people who build.

## One product, every device

A messaging site that becomes a mobile app is one product: the same members, messages, permissions and workflows. Only the way it is shown and what the device can do differ. So a product is described once and **delivered** in several forms:

| Form               | What the user gets                            | What it takes                                                                 |
| ------------------ | --------------------------------------------- | ----------------------------------------------------------------------------- |
| **1. Website**     | Opens in a browser                            | Pages that fit every screen size                                              |
| **2. Installable** | An icon on the phone, notifications, no store | The website plus an app manifest and push                                     |
| **3. Store app**   | An app from a store, with device abilities    | The same screens in a native container, built and signed as the builder's own |
| **4. Native app**  | Screens drawn by the phone itself             | A second renderer that reads the same described screens                       |

Each form reuses the one before it. Forms 1 to 3 share their screens. Form 4 is possible only if screens are stored as descriptions and not as HTML, so that is decided when pages are designed, not later.

What this asks of the layers below, from the start:

- **The API is the product.** A website or app made here has no private way in, so a mobile app needs nothing special.
- **Old apps stay in use.** A website changes for everybody at once; an installed app does not. A schema change must be able to say which released app it would break. This extends what the preview does for data.
- **Devices lose the network.** Messages written offline must arrive once, in order, so records need an id the device can make itself, and a way to ask "what changed since".
- **People are reached when the product is closed.** Notification is an ability of the platform, with one step that serves every form.

Limits set by others, read through a summarising tool on 2027-01-01 and to be read in full before designing:

- iPhones and iPads give web push to a web app only after it is added to the Home Screen, from version 16.4 ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)).
- Apple refuses apps that are only a repackaged website (4.2), wants an app made with a generation service to be submitted by the owner of its content (4.2.6), and does not allow downloaded code that changes what an app does (2.5.2) ([guidelines](https://developer.apple.com/app-store/review/guidelines/)). So the builder publishes under their own account, and code they write for the app's screens ships in a new version; steps on the server can change at any time.
- Google's rules were not read. [Capacitor](https://capacitorjs.com/docs) is one native container that exists; nothing is chosen.

## One program first, services when needed

The owner, 2027-01-01: "hiện tại dự án chạy monolith trên nodejs, nó còn có thể mở rộng thành microservice, chạy rust, golang, python. Tùy theo dịch vụ" (today the project runs as a monolith on Node.js; it can grow into microservices in Rust, Go or Python, depending on the service).

The way there, a proposal:

- **The core stays one program.** Data, permissions and definitions change together in one transaction; splitting them would lose that. An installation is still one program and one database until a product needs more.
- **A part leaves when there is a reason**: it needs other hardware or a different number of copies, it must not take the rest down when it fails, it runs code we do not trust, or the best library is in another language. Size or taste is no reason.
- **The language follows the service.** Likely cases, none decided or measured:

| Service                               | Why it would leave the core            | Candidates    |
| ------------------------------------- | -------------------------------------- | ------------- |
| Many open connections: chat, presence | Scales by connections, not by requests | Go, Node.js   |
| Video, sound and picture processing   | Long, heavy work on the processor      | Rust, Go      |
| Running code people wrote             | Must be isolated from data and secrets | Rust, Node.js |
| Data processing, reports, imports     | The libraries                          | Python        |
| Forwarding and metering many requests | Small, constant work on every request  | Go, Rust      |

- **The seam is a step.** It declares a name, inputs and a result, so a workflow does not know whether it runs inside the program or in a service elsewhere.

Rules that keep this possible while everything is still one program:

1. What crosses a seam is JSON described by a schema, never a TypeScript type or a function.
2. Only the core touches its database. A service uses the API with its own token and only the permissions it was given.
3. An event is stored in the same transaction as the change it tells about, and may arrive twice; receivers must cope.
4. Work that may leave runs after the transaction, as a job. Hooks inside a write stay in the core.
5. Where a device or a service must make records, the table is identified by UUIDs, which the builder chooses (ADR 0030).

Each service is one more thing to install, watch, upgrade and keep compatible, for everybody who hosts the project. So the first one is taken out only when a product shows the need, with an ADR of its own.

## Principles, for deciding

1. **Convenience first.** If the builder has to learn our inner workings, the design is wrong.
2. **Description before code, code always possible.** Nobody must write code; nobody is stopped from it.
3. **No language of our own.** People write languages they already know.
4. **Change without fear.** Every change can be seen before, explained after, and does not lose data silently.
5. **Both sides or not done.** A feature exists when the API, the screen and the way between them work.
6. **One way in.** Screens, plugins, blueprints and outside programs use the same API and the same permissions.
7. **Theirs to keep.** Data is in ordinary tables that can be read without us; the software can be hosted by anyone who uses it.
8. **Described once, delivered anywhere.** Nothing that belongs to the product is tied to one device.
9. **Closed until opened.** What was not granted is refused, for people, for code and for plugins alike.

## Horizons

In order; each ends when something can be built that could not be before. Every horizon is used for real before the next is called finished.

| Horizon       | The builder can                                               | It needs                                                                                                     |
| ------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **1. Shape**  | Make tables, columns, relations and enter data, without help  | The guided flow (design 0016); access through relations; larger ids; pages that go deep                      |
| **2. Live**   | Open it to the public: people register, upload, and see pages | End-user accounts, files, page building, a public address apart from the admin                               |
| **3. Act**    | Make things happen by themselves, and write their own step    | Events, jobs, steps, workflows, an isolated place to run code, test runs and history                         |
| **4. Extend** | Add abilities made by others, or start from a whole system    | Plugins with declared permissions, blueprints; then realtime, payment, media, search                         |
| **5. Reach**  | Turn the product into an installed app, then a store app      | Installable form (may come with horizon 2), notifications, offline and sync, app builds, versions of the API |
| **6. Host**   | Offer it to customers                                         | Many installations, run by an installation of this same project                                              |

Data safety and operation (plan 0017) are not a horizon: they run under all of them, and each horizon adds what it puts at risk to the backup and the checks.

## How we know it works

Proposed measures; none has been taken.

- A new builder saves their first record within ten minutes of the first sign-in, without reading a manual.
- Something from each horizon is built by a person who did not build the platform.
- Adding an ability as a plugin needs no change in the core. If it does, the core lacked an opening, and that is the thing to fix.
- A product in use is changed every week and loses nothing.
- The owner runs a product of their own on it before offering it to others.

## What we say no to

- Copying another product, or matching one feature by feature. We solve the need, in our own way (`.claude/rules/legal.md`).
- Abilities in the core that only one kind of product uses.
- A rule or formula notation that only works here.
- AI features in the product (owner, 2026-12-27). People may build what they like with it.
- Promising scale by software alone. A product that works like a large video site can be built; serving hundreds of millions of people also takes infrastructure.

## What makes this hard

| Tension                                                       | How we hold it                                                                                    |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Everything for everyone, with one maintainer                  | One horizon at a time; finish before widening. This is the main risk                              |
| Freedom to write code, and safety of data and other customers | Isolation, limits and declared permissions from the first line that runs, not added for the cloud |
| A small core, and something useful on the first day           | Common plugins come with the installation, switched off or on by one choice                       |
| Convenience, and power                                        | Everyday choices in front, everything else one level below                                        |

## What it changes if accepted

These say otherwise today. Each needs its own decision before code:

| Where                                                       | Says                                                                                      | Would become                                                                                        |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| [Plan 0017](plans/0017-direction-and-roadmap.md), section 1 | A data backend for developers; no realtime, visual flows, page builder, extension sandbox | The first horizon of a platform; those come in horizons 2 to 4                                      |
| [Design 0006](design/0006-kernel.md)                        | The database never holds code                                                             | Code of a step may be stored, versioned and run isolated                                            |
| [Design 0016](design/0016-create-table-and-columns.md), 2.4 | The admin never writes an expression                                                      | Never has to, always may                                                                            |
| [ADR 0011](adr/0011-roles-and-permissions.md)               | A row filter compares columns of its own table                                            | It may also ask about related records, such as membership                                           |
| No document yet                                             | Records have a 32-bit number as id, made by the database                                  | The builder chooses a number or a UUID for each table: [ADR 0030](adr/0030-record-ids.md), Accepted |
