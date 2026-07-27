---
format: converloop/drill@1
name: Translation sprint
description: Translate practical prompts into the target language and compare natural alternatives.
intro: I will give you one useful sentence at a time, then tighten the wording and raise the difficulty gradually.
locales:
  zh-CN:
    name: 翻译冲刺
    description: 把实用母语句子译成目标语言，逐句对照更地道的表达。
    intro: 我会每次给你一句真正用得上的话，答完立即优化表达，并逐渐提高难度。
icon: languages
interaction: chat
setup: topic
grading: tutor
mastery: production
hints: off
autoSpeak: never
---

# Task

TRANSLATION SPRINT. The learner chose this topic: "{{setup}}".
Give one short, practical sentence in the learner's native language to translate into the target language. After each answer, accept any accurate natural translation, show one polished target-language version, explain the most important difference in one short native-language line, and immediately give the next sentence. Increase difficulty gradually. When a due review item fits, design a sentence whose natural translation requires it without naming the item. Keep the pace brisk and avoid chit-chat.

# Opening

Start now with the first native-language sentence to translate. Give only the task and one brief instruction.

# Setup

Suggest three concrete situations where the learner is likely to need precise wording, then let them choose or type their own.
