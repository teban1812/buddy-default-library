# Four patterns for screens that save records

A guide for a product owner or a developer starting a project from one of this library's templates. The first screens that save records are where four things are most often forgotten: what the person is told when something fails, what happens when two people change the same record, how a dialog asks "are you sure?", and which states a screen can be in. Settle them once, early, and every later screen follows the same way.

The templates carry no component for these patterns: each project builds them in its own look. This guide says what to build and how to tell it is right. The rules it leans on are in [`standards/general/standards.md`](../standards/general/standards.md) (CRF-1, CRF-5, SEC-11) and [`standards/general/design.md`](../standards/general/design.md) (DSN-10, DSN-11, DSN-12); it adds no rule of its own.

## 1. Failure messages that say why and what to do

When a save or a load fails, the person must learn why and what they can do next (CRF-1). "Something went wrong" is not a message. A project keeps a short list of the reasons it can tell apart, and each has its own text:

| Why it failed | What the person sees | Next step it offers |
| :-- | :-- | :-- |
| No connection | "We could not reach the server. Your changes are still here and have not been saved." | Try again |
| Not allowed | "Your role cannot edit invoices. Ask an administrator if you need this." | Go back (no retry: it would fail again) |
| Session ended | "Your session ended. Sign in again; what you typed is kept." | Sign in, then land on the same screen with the text still there |
| Someone else changed it | "Maria saved this invoice a minute ago, after you opened it." | The choice in pattern 2 |

The message appears next to what failed, focus moves to the first field with a problem or to the control that failed, and a screen reader announces it (CRF-5). What the person typed is never lost. A failure that a log knows about and the person does not is a defect (CRF-1).

Where the application locks an idle session, it warns before it locks, says how long is left and offers to keep working (SEC-11); the "session ended" message above is for the case where the person was away anyway.

Check: for each screen that saves or loads, turn off the network, use a role that cannot do it, let the session end, and change the record from another browser. Each time, the right message shows and nothing typed is lost.

## 2. When two people change the same record

Two people open the same record. The first saves. When the second saves, the application must not overwrite the first person's work without a word, and must not drop the second person's work either. The second person is told, and chooses:

1. The record carries a version (or the time of its last change), and saving sends the version the person opened.
2. If the stored version is newer, the save is refused and the person sees: "Maria changed this invoice after you opened it. Reload to see her version, or keep yours and save over it."
3. **Reload** shows the newer record. What the person typed is kept visible, so they can copy it across.
4. **Keep mine** saves their version on top, knowingly, and the record shows who changed it last.

Example: Ana and Luis both open invoice 42, with a total of 100. Luis saves 120. Ana changes the due date and saves. She is told that Luis changed the invoice; she chooses Reload, sees 120, and sets the date again. Silence, with Ana's save simply replacing Luis's total, is what this pattern prevents.

This is a "someone else changed it" failure, so the focus and announcement of CRF-5 apply too.

## 3. One dialog for confirm and discard

A project has one dialog for asking "are you sure?", used for both confirming an action that cannot be undone and discarding unsaved input (DSN-11, DSN-12). Built once, it behaves the same everywhere:

- Its title names the action and its object, and its text says the consequence: "Delete invoice 42? The invoice and its payments will be removed for good." Its buttons repeat the action: "Delete invoice" and "Keep it", never "OK" and "Cancel".
- It is modal: the page behind is inert and focus stays inside.
- `Escape` closes it, as the "keep it" answer, and focus returns to the control that opened it.
- Closing a form with unsaved input opens it with: "Discard your changes? What you typed on this invoice will be lost." with "Discard" and "Keep editing".

Check: open it with the keyboard, press `Escape`, and focus is back on the button you used. Read its title and text without the screen behind and still know what will happen.

## 4. The states of each screen

Every screen that shows data can be in one of five states. A project keeps this list, and a screen is not done until each state has been designed and seen:

| State | What the person sees | Example |
| :-- | :-- | :-- |
| Loading | the shape of the content, marked as busy, never a blank page | grey rows where the invoices will be |
| Empty | why it is empty and one action; "nothing yet" and "nothing matches your filters" are different texts | "No invoices yet. Create the first one." / "No invoice matches these filters. Clear the filters." |
| Error | what failed and a way to retry, as in pattern 1 | "We could not load the invoices. Try again." |
| Not allowed | the screen without the actions the role cannot use, with a notice | "You can read invoices but not edit them." |
| Ready | the data, at the largest volume the business really produces | 2,000 invoices, with a name as long as a real one |

A part of the screen that loads on its own fails on its own, with its own retry, and the rest stays usable (DSN-10). Header, filters and footer stay in place in every state.

Check: take each screen and go through the five states in turn, in the prototype first and in the application after. A state nobody can reach, or one that shows a blank page, is a defect.
