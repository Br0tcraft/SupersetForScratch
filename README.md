# Superset For Scratch

**A Vanilla-Compatible Syntax Superset for Scratch**

Superset For Scratch is a browser extension that adds visual syntax/features to the Scratch editor without modifying the Scratch-VM

![Feature Overview](docs/feature-overview.png)

## Features

- [Custom reporters](docs/features/CustomReporters/README.md) with parameters and return values
- Named timers that run alongside Scratch's built-in timer
- A "When Stop Pressed" hat block
- Broadcast blocks that can carry parameters
- Operators with more than two inputs
- else-if branches
- Boolean blocks such as `visible`, `clone`, `draggable`, and more

## But why, you might ask?

Many of these features are not new concepts to experienced Scratchers. Users often recreate similar functionality manually.

These approaches work, but they require additional setup and aren't particularly easy to use.

Superset For Scratch makes this much easier by automatically generating these patterns for you.

The generated code is often longer than what you would write yourself, and some variables and procedures are given automatically generated names that aren't particularly readable. However, as long as the extension is enabled, you can use these features without having to worry about their underlying implementation.

## How does it work?

Superset For Scratch does not patch or replace the Scratch VM (unlike many other Scratch modifications).

Instead, it introduces additional visual syntax in the editor and translates it into ordinary Scratch-compatible blocks.

The VM only has to execute regular Scratch blocks. The additional syntax is just a visual abstraction over existing functionality.

## Contributions & Ideas

You have an idea for a new feature that can be implemented using existing Scratch blocks? Just open an issue or submit a pull request!

## Installation

Superset For Scratch is available as a browser extension, similar to Scratch Addons.

[`Chrome/Edge`](docs/installation/chrome-edge/README.md)
[`Firefox`](docs/installation/firefox/README.md)

### Screenshots

Screenshots will be added as the documentation expands.

## AI Usage

The extension's UI, as well as some bug fixes and smaller (helper) functions, were created with the help of AI tools and AI-autocomplete. The core architecture and transpilation logic are mostly written by hand.

_(This README contains the word 'Scratch' 20 times, including this one)_

---

Superset For Scratch is not affiliated with the Scratch Team or MIT. It is an independent project created by the Scratch community.