# Rules of execution and verification

## Official session

1. One request at a time, to a model server on the measured machine.
2. Record at least 10 idle minutes with the model loaded before the first goal.
3. Before every goal the chip rests for 30 seconds; then the hottest sensor stays at or below 65 °C for 30 seconds without a break. The first goal follows the idle period and has no fixed rest. If the limit is not reached within 15 minutes, the session ends.
4. The rest belongs to the goal: the goal window starts with it and its heat is counted.
5. One attempt per goal. A failed goal stays in the cost.
6. Run all tasks of the suite once per round, in a new order each round, for at least three rounds.

The numbers of rules 2, 3 and 6 are in the suite files. A session with other numbers is a different measurement.

## The three workflows

`data/methods.json` holds the exact text. Spaces and line breaks are part of it.

**single-call-1.** The question as the only user message. Temperature 0.7.

**campaign-agent-1.** Every message is a single user message without earlier messages.
1. Put the question into `wrapper`. The result is the wrapped task.
2. Send `planning` with the wrapped task and an empty tool list. Temperature 0.
3. Read the plan: the text between the first ```` ```json ```` and the next ```` ``` ````, if present, else the whole answer. If it is not JSON, the plan is one step that sends the wrapped task. If it is JSON without a list of steps, the goal ends without an answer.
4. Send the `prompt` of every step, in order; a step without a prompt sends the wrapped task. If a prompt is not text, the goal ends without an answer. Temperature 0.7. There is no limit on steps.
5. Send `synthesis` with the wrapped task and the results. Its answer is the answer of the goal. Temperature 0.7.

This agent keeps known weaknesses of the campaign agent: its text mentions tools that are not offered, and a step does not see earlier results. They are part of the workload.

**function-calling-1.** Temperature 0, seed 0. The system message, then the turns of the conversation. After each model call, every requested function is executed and its result returned, until the model answers without a call; then the next turn begins. At most 40 model calls.

Every model call may write at most 1,024 tokens unless the entry states another limit.

## Checkers

| Type | The answer passes when |
|---|---|
| `text` | the words of an expected answer appear together, without regard to case and punctuation; `need: all` asks for every expected answer. With `refuse_option_list`, an answer that lists two or more lettered options fails |
| `number` | the final number equals the expected one. The final number is the last one after `####`; else in a `\boxed{}`; else after "answer is", "answer:" or "answer ="; else before "in total" in the last paragraph; else the last number of the text. An expected value with decimals is a rounded value |
| `all_numbers` | every expected number appears |
| `code_cases` | the function gives the expected result in every test case. Checked is the first code block that defines the asked function, unless it only repeats a function of the question |
| `unit_tests` | the function passes the tests of HumanEval. The same block rule applies |
| `tool_state` | in every turn that has reference calls, the model called at least one function, the state of the simulated tools equals the state after the reference calls, and the results of the reference calls were obtained by then. This is the rule of the official BFCL checker for conversations; the simulated tools are in the package bfcl-eval 2026.3.23 |

Code written by a model must run only in an isolated environment without network and without access to your files.

An answer that cannot be judged gets the verdict `none`. It is never counted as a success, and its heat is counted.
