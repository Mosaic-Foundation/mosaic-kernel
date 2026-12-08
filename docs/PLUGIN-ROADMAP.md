# Plugin roadmap

Plugins that are planned but not built yet. When one is built, it moves to `packages/` or `features/` and its entry
here is removed. Each entry says what it does, who asked for it, and roughly how big it is.

## Planned

### Discussions (`civic.discussions`)

A message board inside a space. Members start a post in a category, others reply, and admins can pin or lock posts.

- **Asked for by:** a national network of Civic Hub builders who want one place to share ideas and ask each other
  questions (Dec 2026).
- **What it does:** admin-set categories; posts with replies (built on the kernel's community input, as comments are
  today); pin and lock; "new reply to your post" email; new posts in the daily digest; the code-of-conduct check and
  review queue that other content already goes through.
- **Size:** about 4 to 6 days.

### Messages (`civic.messages`)

One-on-one messages between members, so people can reach each other without trading email addresses.

- **Asked for by:** the same network of hub builders. Most builders don't have each other's contact details today.
- **What it does:** a conversation between two members; unread counts; an email alert ("You have a new message from
  ...") with a link back in, batched so a busy thread doesn't send a flood; block and report. Replying by email can
  come later.
- **Privacy:** messages are private. They never go on the public record, the feed, federation or the space's public
  export. This is the first plugin that keeps private member-to-member data, so it needs its own row-level security
  rules and a review of what the kernel's export and audit log touch.
- **Size:** about 6 to 8 days.

### Members directory fields (change to `features/members`)

Optional profile fields that members choose to share on the Members page: organization, place or hub, a short bio,
and contact links (email, phone, website). Each field is off until the member turns it on, and is shown to signed-in
members only, like the Members page today. Search and filter on the page.

- **Size:** about 2 to 3 days.

### Members-only space (kernel)

A space setting that keeps posts, discussions and events visible to signed-in members only, for networks and working
groups that aren't open to the public. Today every space's content is public.

- **Size:** about 2 to 3 days.
