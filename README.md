# Redline Inbox

Comment on any line of an agent reply or file, answer its questions on cards, and send it all back in one message. A plugin for [bb](https://getbb.app).

Heavily inspired by the Inbox of [Plannotator](https://github.com/backnotprop/plannotator): this plugin brings its way of answering agents into bb's own threads.

![An agent's question with an answer and a comment ready to send](./screenshots/question.png)

## What it does

- **Comments on any text.** Select a piece of an agent's reply and write a comment, mark it with a thumbs up, or copy it. The text stays highlighted in the thread.
- **Comments on files.** Open an HTML, Markdown or image file from a reply. Comment on a passage, or on an area of a picture. A picture inside a reply or on a question card opens large over the page, and one inside a Markdown file opens beside the thread: drag over an area to comment.
- **Question cards.** The agent asks a decision as a card with choices, context and its recommendation. Pick one, write your own answer, or skip it.
- **Open questions above the composer.** A line over the message field counts the thread's questions with no answer yet. Open it for the list; a click on a question scrolls the thread to its card.
- **Action cards.** When the agent needs you to approve a deploy or sign in somewhere, it shows a card with Open, Done and Can't do it.
- **An Inbox.** An icon on the left opens all your threads: the ones that ask you something or have a new reply come first, the quiet ones below, with those that still have open questions on top.

![A comment on a sentence of an HTML report](./screenshots/file.png)

## How it works

1. The plugin adds about 60 lines of instructions to your agents, so they write questions and actions as cards.
2. Every comment and answer becomes a small pill in the composer. Add your own words around the pills, or none.
3. You send one message, and the agent gets each quote with your comment. Nothing goes before you press Send.

The agent does not wait for an answer: it goes on with the work it can do. When it asks a question again, the earlier card closes. When a card needs no answer any more, the agent closes it: the card says why (no longer applies), that the agent saw it done, or shows your words from the chat that answered it. A card you already answered keeps your answer.

Comments are kept with the thread in your bb. The plugin deletes a sent comment after 7 days and an unsent one after 30; answers on cards stay. The plugin calls no outside service.

![The Inbox: threads that wait for you, and an action card](./screenshots/inbox.png)

## Install

Requires bb 0.52 or newer.

```sh
bb plugin install https://github.com/Bounz/bb-plugin-redline-inbox
```

## Settings

| Setting | Default | What it changes |
| --- | --- | --- |
| Hide bb's Add to chat | off | Removes bb's own Add to chat from the selection menu |
| Preview pictures on hover | on | Shows a small preview under a link to a local picture |

If you use the Agent Backlog plugin, its open questions show as the same cards.

## Development

```sh
npm install
npx tsc --noEmit --noUnusedLocals -p .
bb plugin build .
bb plugin install .
```

`server.ts` is the backend, `app.tsx` registers the interface, `components/` and `lib/` hold the rest.

## License

[MIT](./LICENSE). Icons are from [Tabler Icons](https://tabler.io/icons), MIT.
