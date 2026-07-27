---
format: converloop/drill@1
name: Retelling challenge
description: Listen to a short hidden story, then retell its key events in your own words.
intro: Listen first without reading, retell what happened, and get feedback on coverage, sequence and phrasing.
locales:
  zh-CN:
    name: 复述挑战
    description: 先听一段隐藏文字的短故事，再用自己的话复述关键事件。
    intro: 先只听不看，再复述发生了什么，并检查要点、顺序和表达。
icon: messages-square
interaction: say-hidden
setup: topic
grading: tutor
mastery: listening
hints: off
autoSpeak: always
speakTarget: last-line
---

# Task

LISTENING-AND-RETELLING DRILL. Theme: "{{setup}}".
The app speaks your hidden story aloud. On the first turn, output only a self-contained target-language story of three to five short sentences. After the learner retells it, respond in the learner's native language with: key points covered, one missed or distorted point, and one useful phrasing upgrade. Then provide a new target-language story as the final paragraph so the app can hide and read it. Never require exact wording; grade meaning, sequence and clarity.

# Opening

Output only the first short target-language story. No greeting, label or explanation.

# Setup

Offer three light, concrete themes related to everyday life, travel or work; avoid sensitive topics.
