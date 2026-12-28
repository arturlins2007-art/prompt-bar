# Prompt bar

A Claude Code mod that puts one quiet row above the prompt box.

![The bar above the prompt box, with Clawd at the right end](preview.png)

- **Context, 5h and 7d:** how full the chat is, and how much of your plan's limits is used.
- **Cache:** how long the prompt cache stays warm, counting down.
- **Master prompt:** rewrites your rough draft into a clearer, more ambitious prompt, without sending it. One more click brings the old draft back.
- **Clawd:** works while Claude works, plays football when nothing is going on, and can be clicked, stroked, picked up and thrown.

It is made for the Code tab of the Claude desktop app. A terminal shows a plain text version.

## Install

In the desktop app: click **+** next to the prompt box, then **Plugins**, then **Add marketplace** with `arturlins2007-art/prompt-bar`, then **Add plugin**.

At the prompt of a terminal session:

```
/plugin install prompt-bar --marketplace arturlins2007-art/prompt-bar
```

From a shell:

```
claude plugin install prompt-bar --marketplace arturlins2007-art/prompt-bar
```

## What it reads and sends

- **The bar itself sends nothing to a model,** so it uses none of your limits and does not keep the cache alive. It asks the desktop app for the numbers on its usage card, and reads the end of the chat's own file for the cache time.
- **Master prompt makes one request per click,** to Claude Sonnet. It sends your draft and the last few messages of the chat, and counts towards your limits.
- A figure that Claude Code does not know shows as "–".

## Make it yours

Clawd has a scene for different kinds of work: carpentry, a printing press, sword practice, a website, a checklist, a hologram, a book, mail, and standing guard for security work. Which project gets which scene is a short list at the top of [`hooks/projects.ts`](hooks/projects.ts): put your own folder and project names in.

## Good to know

- On the empty new-chat page nothing can move, so Clawd appears once the chat has started.
- In the app's Projects, the main chat and cloud threads do not draw mods.
- This is a fan-made mod, not an official one. Clawd is Anthropic's mascot.

## License

[MIT](LICENSE): use it, change it and share it, as long as the copyright notice stays in.
