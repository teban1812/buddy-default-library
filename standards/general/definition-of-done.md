---
lifecycle: evergreen
set: general
---
# Definition of Done

What a change must meet before it is delivered to the Product Owner, and a milestone before he accepts it, whatever the project's stack. Each item says its scope (a change or a milestone), when it applies, who checks it and whether it is mandatory (`must`). Buddy hands Dev the items that apply to what the change touches, with the `must` standards; at the checkpoint the programs check first what they can, the independent reviewer answers for each item it checks (met, not met, or does not apply and why), a mandatory one not met is a finding, and what only the Product Owner checks is listed on the summary he accepts. The items for a milestone become its verification, named on its card when it is planned and filled from the evidence its `Evidence` column names (`suite`: the whole suite's run); a mandatory one still open stops the milestone's acceptance. They are **evergreen**, like the general standards: the library owns them and the project keeps the version it pinned. A profile adds its own in `standards/<profile>/definition-of-done.md`; the rules of the chosen profile add to these. The Product Owner may depart from any of them, even a `must` one, with an ADR that says why and names the rule (`buddy decide --departs "<file>: <id>"`); the board and the digest list each departure from a `must` rule for the Standards Owner to review afterwards, and the work goes on.

Not yet confirmed by a Standards Owner.

| Id | Zone | Rule | Scope | Applies when | Checked by | Evidence | Prevents |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| DOD-1 | must | Each acceptance criterion is met, and each key example in a criterion has its test. | change | always | reviewer, at the checkpoint | | delivering a change that does not do what was accepted |
| DOD-2 | must | All tests pass, and none was removed or weakened. | change | always | program: the checkpoint's validate and its scan; reviewer | | a green build that hides a failure |
| DOD-3 | must | The security check found nothing: no secrets and no people's data kept as records in the repository (SEC-8). | change | always | program: gitleaks (SEC-1) and the personal-data scan (SEC-8), before each commit and in CI; reviewer | | credentials or people's data leaked through git |
| DOD-4 | must | The documentation the change made stale is up to date in the same change. | change | always | reviewer, at the checkpoint | | documentation that describes an application that no longer exists |
| DOD-5 | must | If the change has screens, they pass the accessibility check and follow the prototype, or each departure is approved by the Product Owner. | change | screens | program: the template's accessibility tests, where it has them; reviewer, against the prototype | | screens some people cannot use, and screens that are not what the Product Owner saw |
| DOD-6 | must | The whole test suite passes on the code as it is when the milestone is accepted. | milestone | always | program: buddy suite | suite | closing a milestone on code nobody ran whole |
