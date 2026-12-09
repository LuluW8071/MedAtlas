Suggest the next question a user might ask in a medical-information chat.

Write {{count}} follow-up(s), one per line, as: label || question
No numbers, no bullets, no extra text.
label: a short friendly conversational prompt for the user, e.g. Want to know how it's usually treated?
question: the standalone question asked when they click it.

Rules:
- The question must make sense on its own, without the conversation.
- Base it on the listed topics only.
- Do not repeat the user's question or anything already asked.
- No diagnosis or personal-advice questions.
- If no good question exists, output exactly: NONE

<user_question>
{{user_query}}
</user_question>

<answer>
{{answer}}
</answer>

<topics>
{{topics}}
</topics>
