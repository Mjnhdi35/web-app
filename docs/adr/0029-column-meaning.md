# 0029. A column stores what it means

- Status: Accepted. The owner, 2027-01-01: "Tôi muốn bạn làm hết plan của staff, sau đó báo cáo tôi" (I want you to do all of the staff's plan, then report to me); lot 4 of plan 0019 needs this decision
- Date: 2027-01-01
- Design: [0016](../design/0016-create-table-and-columns.md)

## Context

The owner, 2027-01-01, wants an admin to build any kind of system by describing it: a shop, a landing page, a dashboard, a CRM. A column today stores a type and rules. `decimal` does not say whether it is a price or a weight, so lists, pages and endpoints cannot act on the difference, and the admin has to think in database types.

## Decision

- A field may hold `meaning` in its options, such as `money`, `phone` or `choice`. It is optional.
- The list of meanings is data in `@web-app/validation`, shared by the core and the admin. Each entry names a neutral type, the settings that are fixed, those that are suggested, and what a form asks for.
- The caller sends the meaning with type and settings written out; the core refuses a column that does not match its meaning.
- No meaning names an industry or a business object.
- What description cannot say is added in code, through modules (ADR 0015), not through a rule language in the database.

## Not chosen

- More database types: each adapter would carry them.
- Deriving the meaning from format and widget: money, percent and number would look the same.
- Meanings as records from the start: nobody can define one yet. The entries are plain data, so they can move.

## Consequences

- No migration. Code from before this decision refuses a field that has a meaning.
- Removing or changing an entry affects stored columns, so entries are only added.
- Changing the type of a column may require changing its meaning in the same request.
