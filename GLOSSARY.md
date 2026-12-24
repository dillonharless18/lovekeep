# Glossary

Kin's domain terms. Code, tests, tickets and docs use these terms in exactly these senses.

- **Household**: the unit that owns every piece of data and one subscription. It holds two or more Members, in order, and has one time zone, set from the phone's at setup. v1 serves a Household of two partners, which its screens and copy call a couple; in code and docs it is still a Household. _Avoid_: Couple, group, family.
- **Member**: one of the people in a Household. A Member is either **linked** (signed in on their own device) or **unlinked** (a name and an optional email, with no app account).
- **Member colour**: the colour that marks a Member's things on screen, such as the Topics that come from them and the ActionItems they own. In v1 it follows Member order (the first Member is coral, the second teal, then the cycle repeats) and nothing is stored; letting a Household pick its colours at setup is visual-design ticket 07. A Member colour never carries meaning alone: the Member's initial or name always comes with it.
- **You** and **Partner**: relative to whoever is signed in. "You" is the Member the signed-in person is, and the rest are the **other Members**. In a Household of two partners, the other Member is the "Partner".
- **Identity**: who someone is as an identity provider (Apple or Google) vouches for it: the provider plus a stable subject. The same subject from two providers is two different Identities. A Member linked to an Identity is a linked Member.
- **Session**: a sign-in on one device, held as a session token. A Session belongs to an Identity, not to a Member, so it exists before the Household is set up.
- **Device**: one installation of the app, registered for the Member signed in on it. It is known by its **Device token**, the push token Expo issues to that installation. A Device belongs to one Member at a time, and reminders reach a Member through their Devices. Each time a Device registers, it gets a new **registration**, known by when it registered. A push goes to one registration, and Kin forgets a Device only while it still holds that registration.
- **Push receipt**: the push service's later answer on whether a push reached a Device. Kin awaits one for each push the service accepts, for up to a day, and forgets the Device when the receipt says it's no longer registered, unless it was registered again since.
- **Recording Member**: the Member whose phone records a given Meeting.
- **Meeting**: one session of the Household, held on the Meeting Schedule or started unscheduled. Its states: scheduled → in progress → uploaded → processing → summarized (or failed). "Weekly" and "next week" in copy and specs mean "the next Meeting", whatever the schedule.
- **Meeting Schedule**: the Household's recurring slot, from which Meetings are generated. It repeats every N weeks (1 to 4) on a weekday, or monthly on the first, second, third, fourth or last weekday, at a local time in the Household's time zone (an IANA zone, set from the phone's at setup). Meetings keep that local time across daylight-saving changes. A single Meeting can be skipped or moved without changing the recurrence.
- **Occurrence**: a date the Meeting Schedule's recurrence puts a Meeting on. It names that Meeting when it's skipped or moved, even after a move to another day.
- **Calendar invite**: the one recurring event each Member with an email gets in their own calendar. Every change to the Meeting Schedule updates it, and deleting the Household cancels it.
- **Household invite**: a linked Member's offer to their Household's unlinked Member to join it. A Household has at most one: a new one replaces it, and it ends when its waiting join is confirmed or declined, when it's cancelled, or after 7 days. _Avoid_: "invite" alone, which could mean a Calendar invite.
- **Join code**: the short code that redeems a Household invite, shown once to the Member who made it and typed in by the person joining. Kin keeps only its hash.
- **Waiting join**: what redeeming a join code makes: one person's request to join, held on the Household invite until the Household's linked Member (the inviter) answers it. An invite holds at most one, a person waits for at most one Household, and it ends with its invite. Until it's confirmed the person has no access to the Household; confirming links their Identity to the invited Member, and declining ends the invite and its code. The person can withdraw it, which leaves the code working. _Avoid_: "pending member".
- **Invite budget**: at most 20 Calendar invite recipients, requests and cancels alike, per signed-in person in any rolling 24 hours. It isn't Household data, so deleting the Household doesn't reset it.
- **Topic**: something a Member wants to discuss. It lives in the **Topic Inbox** until a Meeting takes it up.
- **Topic author**: the Member a Topic comes from, whoever typed it. On a shared phone a Member can add a Topic from their partner; the partner is its author, and it stays theirs once they sign in on their own phone.
- **Private Topic**: a Topic that only its author can see until the Meeting starts. Only its author can make a Topic private, so one Member never adds a Private Topic from another.
- **Agenda**: what is presented at the start of a Meeting: new Topics, Carryover Topics, Resurfaced Memories, open ActionItems and upcoming ImportantDates.
- **Carryover**: an unresolved Topic or unfinished ActionItem rolling forward onto the next Agenda.
- **Consent**: the explicit "we're both OK recording this" confirmation, stored on the Meeting. Every Member confirms on the Recording Member's phone, so the record states what that phone reported: the Members' names, the Recording Member and when it was given.
- **Transcript**: the speaker-labelled text of a Meeting's recording.
- **Speaker Mapping**: the link between the transcript's speaker labels (Speaker 1, Speaker 2) and Members.
- **Meeting analysis**: what the Meeting analyzer reads from a Transcript, before it becomes a Summary: Decisions, ActionItems and Memories, each item's text in the Household's language. _Avoid_: LLM output, extraction.
- **Summary**: the structured outcome of a Meeting: Decisions, ActionItems, Memories, detected dates and the Topics covered.
- **Decision**: something the Members agreed on.
- **ActionItem**: a task with an owner Member and an optional due date. Until the Speaker Mapping is confirmed, its owner may be only a **speaker label** (Speaker 1, Speaker 2), or no one when the analysis names no owner. A Member can choose the owner of a Meeting's ActionItem: this **chosen owner** takes the place of the one in the Summary, and the last choice wins. An ActionItem comes from a Meeting's Summary, or a Member **adds it by hand** outside any Meeting; one added by hand always has an owner Member. It is **open** until a Member marks it **done**, and it can be reopened.
- **Memory**: a durable fact worth keeping (for example "wants to visit Asheville" or "stressed about daycare costs"). The Memory store is the core asset, and resurfacing and Date Ideas read from it. Each Memory has a **Memory kind**: a fact, a preference, an intention or promise (`intention`), or a concern.
- **Resurfacing**: bringing an old Memory or promise back at the right time (for example "3 weeks ago: plan a weekend away").
- **ImportantDate**: a birthday, an anniversary or a custom date, with lead-time reminders.
- **Date Idea**: a date-night suggestion derived from the Household's Memories, never from a generic list.
- **Job**: one piece of background work, such as "process meeting" for a Meeting. Running a Job again gives the same result, so a Job queued twice is harmless.
- **Work queue**: where Kin puts Jobs to run in the background, after the request that asked for them has answered.
- **Entitlement**: whether the Household may process new Meetings. The first Meeting is free; after that a subscription is needed.
