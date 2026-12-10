---
lifecycle: evergreen
set: cloudflare-better-auth
---
# Definition of Done: web on Cloudflare with Better Auth

The Definition of Done of this profile, on top of the general one (`standards/general/definition-of-done.md`), which says when it is checked, how a rule not met is reported and how the Product Owner departs from one. Like that one, it is evergreen and the library keeps it up to date.

Not yet confirmed by a Standards Owner.

| Id | Zone | Rule | Scope | Applies when | Checked by | Prevents |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| DOD-CF-1 | must | Each screen the change adds or changes has an axe accessibility test under `tests/`, in light and dark mode, and it passes. | change | screens | program: the axe tests in validate; reviewer | a screen that passes because no accessibility test ever looked at it |
