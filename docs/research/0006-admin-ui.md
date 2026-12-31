# 0006: Making the admin easy to use: shadcn/ui, and how Strapi and Directus are used

Read on 2026-12-31. Public pages only, through a summarising fetch tool; no competitor source was opened. Nothing here is approved.

## Question

The owner, 2026-12-31: the UI is too hard to operate and needs much more; study the shadcn components and templates; you refer to Strapi and Directus but do you not know what they are used for. The decision it serves: what to build in the admin next.

## 1. What Strapi and Directus are used for

| Product  | Uses it names itself                                                                                                                   | Source                        |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| Strapi   | Websites, mobile apps, ecommerce, app back end, learning systems, intranet, product information (PIM)                                  | [home](https://strapi.io/)    |
| Directus | Websites and apps from a database, editing content without tickets, governing data access, replacing spreadsheets, extending the admin | [home](https://directus.com/) |

Directus also names AI uses, which are out of scope here.

The common job: **a person who does not write code works with the data all day**, and a developer gets an API without writing an admin screen. The admin is the product, not an extra.

### What their editors can do

| Task               | Strapi ([content manager](https://docs.strapi.io/cms/features/content-manager)) | Directus ([explore](https://directus.com/docs/guides/content/explore)) | Here (read from the code)                         |
| ------------------ | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------- |
| Find               | Text search, combined filters                                                   | Search, filters with AND and OR                                        | One condition, no search                          |
| Columns            | Show, hide, reorder                                                             | Layouts                                                                | All columns, technical names                      |
| Saved views        | View settings                                                                   | Bookmarks                                                              | None                                              |
| Many records       | Bulk actions                                                                    | Bulk edit and delete                                                   | One at a time                                     |
| Relations          | Search and pick                                                                 | Not read                                                               | **Type the id as a number**                       |
| Configure the form | Labels, placeholders, sizes, title field                                        | Not read                                                               | Label and widget, set only when the field is made |

## 2. Problems in the admin today

Read from the code of pull request 42; the screens were not used.

1. A relation is a number input (`apps/web/lib/table-form.ts`).
2. The top bar has no "Content" entry; tables are cards on the home page.
3. A table has one filter condition, no search, a fixed page of 20, no column choice, no bulk action.
4. Column headers are field names, not labels.
5. Permissions are typed: field names separated by commas, the row filter as raw JSON.
6. The data model can add and delete a field, not edit it; the form sits under the list.
7. Delete asks through `window.confirm`; loading is the word "Loading"; there is no message after saving.

## 3. shadcn/ui

The registry lists 66 components ([components](https://ui.shadcn.com/docs/components)). The project uses style `base-nova` and has about ten.

| Problem | Components                                                                                                                                                       |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | Combobox, Command                                                                                                                                                |
| 2       | Sidebar, Breadcrumb                                                                                                                                              |
| 3, 4    | Data table guide: sort, search, pages, columns, row selection ([guide](https://ui.shadcn.com/docs/components/base/data-table)), Dropdown Menu, Checkbox, Popover |
| 5       | Checkbox, Switch, Toggle Group                                                                                                                                   |
| 6       | Sheet, Tabs                                                                                                                                                      |
| 7       | Alert Dialog, Toast, Skeleton, Empty                                                                                                                             |
| Forms   | Field, Calendar and Date Picker, Switch, Textarea                                                                                                                |

Templates ([blocks](https://ui.shadcn.com/blocks); categories featured, sidebar, login, signup):

| Block          | Use                          | New packages (from its registry entry)                  |
| -------------- | ---------------------------- | ------------------------------------------------------- |
| `sidebar-07`   | The admin frame              | None listed; components only                            |
| `login-03`     | Sign-in page                 | Not checked                                             |
| `dashboard-01` | Frame, charts and data table | `@dnd-kit/*`, `@tanstack/react-table`, `zod`, and chart |

`dashboard-01` is more than is needed: there is nothing to chart yet, and `zod` may only be used through `validation`. Take `sidebar-07` for the frame and build the table from the guide.

## 4. Constraints

- Each new package needs the owner's approval. Components are copied into `packages/ui`; some bring packages (icons `lucide-react`, others not checked). shadcn/ui is MIT as far as known here; the licence was not opened today.
- Only the official registry (the repository's shadcn note).
- Directus's licence forbids competing use (research 0003): features are compared in our words, nothing is copied.
- Components live in `packages/ui`, which only displays; data stays in `apps/web`.

## 5. Proposal

In this order, one pull request each:

| #   | Slice                                                                       | Done when                                             |
| --- | --------------------------------------------------------------------------- | ----------------------------------------------------- |
| U1  | Frame: sidebar with the content tables, breadcrumb, toast, dialog           | Every screen is reached in one click from the sidebar |
| U2  | Relation picker                                                             | A related record is found by its name and picked      |
| U3  | List: search, columns, labels, selection, bulk delete                       | An editor finds and removes 20 records without ids    |
| U4  | Form: field layout, date picker, switch, sheet for quick edit               | A blog post is written without leaving the list       |
| U5  | Data model and permission screens: edit a field, tick boxes, filter builder | A role is made without typing JSON                    |

U2 and U3 need an API decision first: which field names a record, and a search over several fields. The query language has `contains` on one field; whether it combines conditions with "or" was not checked.

## 6. Not checked

- The running admin was not used; it needs a sign-in.
- Strapi and Directus were not installed; their relation pickers and form builders were judged from documentation.
- Package sizes, licences of new packages, and accessibility of the blocks.
