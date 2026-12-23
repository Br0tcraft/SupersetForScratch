# Custom Reporters

This was the first feature I built for Superset For Scratch.
Basically it lets you create your own reporter blocks, similar to the TurboWarp "Custom Reporters" extension. The difference is that Superset For Scratch isn't a VM extension, it's a browser extension that extends the Scratch editor without changing the Scratch VM itself.
That means you can still publish and share projects made with it on the Scratch website, and players don't need the extension installed.

![example](custom-reporter-example.png)

This is a pretty simple example of a custom reporter. It takes a value and returns double of it.

Experienced Scratch users have probably built workarounds like this before (minus the part where it only doubles a number). Most of the time you use a variable as a kind of return slot: run a normal custom block, then read that variable as a reporter. It works, it's just not very clean or nice to use. Superset For Scratch makes the authoring side way easier.

Under the hood it's not nearly that simple though.
What the VM actually executes is a translation of the custom reporter into a regular custom block, plus extra code to keep it as recursion-safe as possible.

![example](compiled-blocks-raw.png)

The generated variable and list names aren't readable at all.
To make things easier to follow, I renamed them in the screenshot below so you can tell what's going on.

![example](compiled-blocks-renamed.png)

As mentioned earlier, one way to fake a return value is a variable. That falls apart as soon as recursion gets involved. If a custom reporter calls itself, the variable gets overwritten and you lose the earlier result.
To avoid that, it uses a list internally as a return stack. On call, the return value gets pushed onto the list. Once the reporter finishes, it gets popped/read back out.

The browser extension detects those patterns and translates them back in the editor, so as a user you only see and work with the custom reporter blocks and don't have to care about the internals.

(As a side effect, projects look a bit longer and messier without the extension, though depending on how you look at it you can treat that as light obfuscation that makes copying code a bit harder)

## Limitations

Because of how the Scratch VM runs code, you can run into race conditions if a custom reporter takes more than one frame to finish. Scratch doesn't have true threads, it runs active scripts a bit at a time and switches between them every frame (or whenever it hits a yield point like a loop end or a `wait` block). If two scripts call a custom reporter at the same time and both yield before finishing, they end up taking turns writing to and popping from the same return stack, which messes up the results.

To avoid that, I'd recommend enabling the extension option that forces custom reporters to use **"run without screen refresh"**. That keeps the reporter from yielding mid-call so it finishes in one go before another script can touch the stack.

