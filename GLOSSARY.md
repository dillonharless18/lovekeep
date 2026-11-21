# Glossary

Kin's domain terms. Code, tests, tickets and docs use these terms in exactly these senses.

- **Household**: the unit that owns every piece of data and one subscription. It holds two or more Members, in order. v1 serves a Household of two partners, which its screens and copy call a couple; in code and docs it is still a Household. _Avoid_: Couple, group, family.
- **Member**: one of the people in a Household. A Member is either **linked** (signed in on their own device) or **unlinked** (a name and an optional email, with no app account).
- **You** and **Partner**: relative to whoever is signed in. "You" is the Member the signed-in person is, and the rest are the **other Members**. In a Household of two partners, the other Member is the "Partner".
- **Identity**: who someone is as an identity provider (Apple or Google) vouches for it: the provider plus a stable subject. The same subject from two providers is two different Identities. A Member linked to an Identity is a linked Member.
- **Session**: a sign-in on one device, held as a session token. A Session belongs to an Identity, not to a Member, so it exists before the Household is set up.
- **Recording Member**: the Member whose phone records a given Meeting.
- **Meeting**: one weekly session. Its states: scheduled → in progress → uploaded → processing → summarized (or failed).
- **Meeting Schedule**: the Household's recurring weekly slot, from which Meetings are generated.
- **Topic**: something a Member wants to discuss. It lives in the **Topic Inbox** until a Meeting takes it up.
- **Private Topic**: a Topic that only its author can see until the Meeting starts.
- **Agenda**: what is presented at the start of a Meeting: new Topics, Carryover Topics, Resurfaced Memories, open ActionItems and upcoming ImportantDates.
- **Carryover**: an unresolved Topic or unfinished ActionItem rolling forward onto the next Agenda.
- **Consent**: the explicit "we're both OK recording this" confirmation, stored on the Meeting.
- **Transcript**: the speaker-labelled text of a Meeting's recording.
- **Speaker Mapping**: the link between the transcript's speaker labels (Speaker 1, Speaker 2) and Members.
- **Summary**: the structured outcome of a Meeting: Decisions, ActionItems, Memories, detected dates and the Topics covered.
- **Decision**: something the Members agreed on.
- **ActionItem**: a task with an owner Member and an optional due date.
- **Memory**: a durable fact worth keeping (for example "wants to visit Asheville" or "stressed about daycare costs"). The Memory store is the core asset, and resurfacing and Date Ideas read from it.
- **Resurfacing**: bringing an old Memory or promise back at the right time (for example "3 weeks ago: plan a weekend away").
- **ImportantDate**: a birthday, an anniversary or a custom date, with lead-time reminders.
- **Date Idea**: a date-night suggestion derived from the Household's Memories, never from a generic list.
- **Entitlement**: whether the Household may process new Meetings. The first Meeting is free; after that a subscription is needed.
