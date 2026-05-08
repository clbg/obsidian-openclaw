import { defineConfig } from "vitepress";

export default defineConfig({
  title: "OpenClaw",
  description: "Obsidian plugin — chat with OpenClaw AI agent via WebSocket",

  head: [
    ["link", { rel: "icon", type: "image/x-icon", href: "/favicon.ico" }],
    ["link", { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32x32.png" }],
    ["link", { rel: "icon", type: "image/png", sizes: "16x16", href: "/favicon-16x16.png" }],
    ["link", { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" }],
  ],

  themeConfig: {
    nav: [
      { text: "Home", link: "/" },
      { text: "Getting Started", link: "/getting-started/" },
      { text: "Usage", link: "/usage/" },
    ],

    sidebar: [
      {
        text: "Getting Started",
        items: [
          { text: "Overview", link: "/getting-started/" },
          { text: "Quick Start", link: "/getting-started/quick-start" },
        ],
      },
      {
        text: "Usage",
        items: [
          { text: "Basic Usage", link: "/usage/" },
          { text: "Note Mentions", link: "/usage/mentions" },
          { text: "Sending Images", link: "/usage/sending-images" },
          { text: "Session History", link: "/usage/session-history" },
          { text: "Multi-Session", link: "/usage/multi-session" },
          { text: "Floating Chat", link: "/usage/floating-chat" },
          { text: "Chat Export", link: "/usage/chat-export" },
          { text: "Commands & Hotkeys", link: "/usage/commands" },
        ],
      },
      {
        text: "Help",
        items: [
          { text: "FAQ", link: "/help/faq" },
          { text: "Troubleshooting", link: "/help/troubleshooting" },
        ],
      },
    ],

    footer: {
      message: "Released under the Apache 2.0 License.",
      copyright: "Forked from RAIT-09/obsidian-agent-client",
    },

    search: {
      provider: "local",
    },
  },
});
