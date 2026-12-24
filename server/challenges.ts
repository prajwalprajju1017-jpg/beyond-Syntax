import type {
  CodingChallenge,
  PracticeQuestionItem,
  ProgrammingLanguage,
} from '../src/types.ts';

export const STARTER_CODE: Record<ProgrammingLanguage, string> = {
  python: `# Try running this code to see Beyond Syntax analyze a real indexing bug!
scores = [85, 90, 78, 92, 88]

for i in range(1, len(scores) + 1):
    print(f"Student {i}: {scores[i]}")
`,
  javascript: `// Try running this code to inspect output or test a bug!
const scores = [85, 90, 78, 92, 88];

for (let i = 1; i <= scores.length; i++) {
  console.log("Student " + i + ": " + scores[i].toFixed(1));
}
`,
  c: `#include <stdio.h>

int main() {
    int nums[3] = {10, 20, 30};
    int sum = 0;
    for (int i = 0; i < 3; i++) {
        sum += nums[i];
    }
    printf("Sum = %d\\n", sum)
    return 0;
}
`,
  cpp: `#include <iostream>
#include <vector>
using namespace std;

int main() {
    vector<int> nums = {4, 8, 15, 16};
    int total = 0;
    for (size_t i = 0; i < nums.size(); i++) {
        total += nums[i];
    }
    cout << "Total = " << total << endl;
    return 0;
}
`,
  java: `public class Main {
    public static void main(String[] args) {
        int[] scores = {85, 90, 78, 92};
        int sum = 0;
        for (int i = 0; i < scores.length; i++) {
            sum += scores[i];
        }
        System.out.println("Sum = " + sum);
    }
}
`,
};

export const CODING_CHALLENGES: CodingChallenge[] = [
  {
    id: 'sum-positive-nums',
    title: 'Sum of Positive Integers',
    conceptId: 'loop_bounds',
    conceptLabel: 'Loops & Conditionals',
    difficulty: 'beginner',
    description:
      'Read an integer N from standard input, followed by N integers on the next line. Print the sum of only the positive integers (> 0).',
    constraints: ['1 <= N <= 100', 'Each integer is between -1000 and 1000', 'Print only the final integer sum'],
    starterCode: {
      python: `n = int(input())
nums = list(map(int, input().split()))
total = 0
for x in nums:
    # Add x if it is positive
    pass
print(total)
`,
      javascript: `const fs = require('fs');
const tokens = fs.readFileSync(0, 'utf8').trim().split(/\\s+/).map(Number);
const n = tokens[0];
let total = 0;
for (let i = 1; i <= n; i++) {
  // Add tokens[i] if positive
}
console.log(total);
`,
      c: `#include <stdio.h>

int main() {
    int n, x, total = 0;
    if (scanf("%d", &n) != 1) return 0;
    for (int i = 0; i < n; i++) {
        scanf("%d", &x);
        // Add x if positive
    }
    printf("%d\\n", total);
    return 0;
}
`,
      cpp: `#include <iostream>
using namespace std;

int main() {
    int n, x, total = 0;
    cin >> n;
    for (int i = 0; i < n; i++) {
        cin >> x;
        // Add x if positive
    }
    cout << total << "\\n";
    return 0;
}
`,
      java: `import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        if (!sc.hasNextInt()) return;
        int n = sc.nextInt();
        int total = 0;
        for (int i = 0; i < n; i++) {
            int x = sc.nextInt();
            // Add x if positive
        }
        System.out.println(total);
    }
}
`,
    },
    testCases: [
      { label: 'Mixed numbers', stdin: '5\n3 -2 7 0 -5\n', expectedStdout: '10' },
      { label: 'All negative', stdin: '3\n-1 -4 -9\n', expectedStdout: '0' },
      { label: 'All positive', stdin: '4\n1 2 3 4\n', expectedStdout: '10' },
    ],
  },
  {
    id: 'safe-last-element',
    title: 'Last Valid Element',
    conceptId: 'zero_based_indexing',
    conceptLabel: 'Zero-Based Indexing',
    difficulty: 'beginner',
    description:
      'Read a count N followed by N space-separated integers. Print the first element and the last element separated by a single space.',
    constraints: ['1 <= N <= 50', 'Use zero-based indexing safely even when N = 1'],
    starterCode: {
      python: `n = int(input())
arr = list(map(int, input().split()))
# Print first and last element separated by a space
print(arr[0], arr[n - 1])
`,
      javascript: `const fs = require('fs');
const tokens = fs.readFileSync(0, 'utf8').trim().split(/\\s+/).map(Number);
const n = tokens[0];
const arr = tokens.slice(1, n + 1);
console.log(arr[0] + ' ' + arr[arr.length - 1]);
`,
      c: `#include <stdio.h>

int main() {
    int n;
    scanf("%d", &n);
    int arr[55];
    for (int i = 0; i < n; i++) scanf("%d", &arr[i]);
    printf("%d %d\\n", arr[0], arr[n - 1]);
    return 0;
}
`,
      cpp: `#include <iostream>
#include <vector>
using namespace std;

int main() {
    int n;
    cin >> n;
    vector<int> arr(n);
    for (int i = 0; i < n; i++) cin >> arr[i];
    cout << arr[0] << " " << arr[n - 1] << "\\n";
    return 0;
}
`,
      java: `import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int n = sc.nextInt();
        int[] arr = new int[n];
        for (int i = 0; i < n; i++) arr[i] = sc.nextInt();
        System.out.println(arr[0] + " " + arr[n - 1]);
    }
}
`,
    },
    testCases: [
      { label: 'Five elements', stdin: '5\n12 24 36 48 60\n', expectedStdout: '12 60' },
      { label: 'Single element', stdin: '1\n99\n', expectedStdout: '99 99' },
    ],
  },
  {
    id: 'factorial-function',
    title: 'Iterative Factorial Function',
    conceptId: 'functions_iteration',
    conceptLabel: 'Functions & Iteration',
    difficulty: 'intermediate',
    description:
      'Read a non-negative integer N (0 <= N <= 12) and print N! (factorial of N). Remember that 0! equals 1.',
    constraints: ['0 <= N <= 12', 'Handle N = 0 accurately'],
    starterCode: {
      python: `def factorial(n):
    result = 1
    for i in range(2, n + 1):
        result *= i
    return result

n = int(input())
print(factorial(n))
`,
      javascript: `const fs = require('fs');
const n = Number(fs.readFileSync(0, 'utf8').trim());

function factorial(k) {
  let res = 1;
  for (let i = 2; i <= k; i++) res *= i;
  return res;
}

console.log(factorial(n));
`,
      c: `#include <stdio.h>

long long factorial(int n) {
    long long res = 1;
    for (int i = 2; i <= n; i++) res *= i;
    return res;
}

int main() {
    int n;
    scanf("%d", &n);
    printf("%lld\\n", factorial(n));
    return 0;
}
`,
      cpp: `#include <iostream>
using namespace std;

long long factorial(int n) {
    long long res = 1;
    for (int i = 2; i <= n; i++) res *= i;
    return res;
}

int main() {
    int n;
    cin >> n;
    cout << factorial(n) << "\\n";
    return 0;
}
`,
      java: `import java.util.Scanner;

public class Main {
    static long factorial(int n) {
        long res = 1;
        for (int i = 2; i <= n; i++) res *= i;
        return res;
    }

    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int n = sc.nextInt();
        System.out.println(factorial(n));
    }
}
`,
    },
    testCases: [
      { label: 'Base case 0!', stdin: '0\n', expectedStdout: '1' },
      { label: '5!', stdin: '5\n', expectedStdout: '120' },
      { label: '8!', stdin: '8\n', expectedStdout: '40320' },
    ],
  },
  {
    id: 'count-vowels',
    title: 'Count Vowels in Text',
    conceptId: 'strings_traversal',
    conceptLabel: 'Strings & Character Traversal',
    difficulty: 'intermediate',
    description:
      'Read a single line of text and print the count of English vowels (a, e, i, o, u — both uppercase and lowercase).',
    constraints: ['Line length <= 200 characters', 'Case-insensitive vowel matching'],
    starterCode: {
      python: `text = input()
count = 0
for ch in text.lower():
    if ch in "aeiou":
        count += 1
print(count)
`,
      javascript: `const fs = require('fs');
const text = fs.readFileSync(0, 'utf8').trim().toLowerCase();
let count = 0;
for (const ch of text) {
  if ('aeiou'.includes(ch)) count++;
}
console.log(count);
`,
      c: `#include <stdio.h>
#include <ctype.h>

int main() {
    char s[256];
    if (!fgets(s, sizeof(s), stdin)) return 0;
    int count = 0;
    for (int i = 0; s[i] != '\\0'; i++) {
        char c = tolower((unsigned char)s[i]);
        if (c == 'a' || c == 'e' || c == 'i' || c == 'o' || c == 'u') count++;
    }
    printf("%d\\n", count);
    return 0;
}
`,
      cpp: `#include <iostream>
#include <string>
#include <cctype>
using namespace std;

int main() {
    string s;
    getline(cin, s);
    int count = 0;
    for (char ch : s) {
        char c = tolower(static_cast<unsigned char>(ch));
        if (c == 'a' || c == 'e' || c == 'i' || c == 'o' || c == 'u') count++;
    }
    cout << count << "\\n";
    return 0;
}
`,
      java: `import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        if (!sc.hasNextLine()) return;
        String s = sc.nextLine().toLowerCase();
        int count = 0;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == 'a' || c == 'e' || c == 'i' || c == 'o' || c == 'u') count++;
        }
        System.out.println(count);
    }
}
`,
    },
    testCases: [
      { label: 'Mixed case', stdin: 'BeyondSyntax\n', expectedStdout: '3' },
      { label: 'No vowels', stdin: 'rhythm\n', expectedStdout: '0' },
    ],
  },
];

export const TOPIC_PRACTICE_QUESTIONS: PracticeQuestionItem[] = [
  {
    id: 'tp-idx-1',
    conceptId: 'zero_based_indexing',
    conceptLabel: 'Zero-Based Indexing',
    difficulty: 'beginner',
    question: 'In a list of 5 elements, what is the last valid non-negative index?',
    codeSnippet: 'items = ["a", "b", "c", "d", "e"]',
    options: ['5', '4', '3', '1'],
    correctIndex: 1,
    explanation:
      'Because indexing starts at 0, a list of length N has valid indices from 0 through N - 1. For 5 items, the last index is 4.',
  },
  {
    id: 'tp-idx-2',
    conceptId: 'zero_based_indexing',
    conceptLabel: 'Zero-Based Indexing',
    difficulty: 'beginner',
    question: 'Why does accessing items[len(items)] raise an IndexError in Python?',
    codeSnippet: 'items = [10, 20, 30]\nprint(items[len(items)])',
    options: [
      'len(items) returns 2 instead of 3',
      'len(items) is 3, while valid indices are only 0, 1, and 2',
      'Lists cannot hold numbers inside print()',
      'Python indices start at 1',
    ],
    correctIndex: 1,
    explanation:
      'len(items) is 3, which is one step past the last element at index 2. Use len(items) - 1 or range(len(items)).',
  },
  {
    id: 'tp-loop-1',
    conceptId: 'loop_bounds',
    conceptLabel: 'Loops & Bounds',
    difficulty: 'beginner',
    question: 'Which values are printed by range(1, 5) in Python?',
    codeSnippet: 'for i in range(1, 5):\n    print(i)',
    options: ['1, 2, 3, 4, 5', '0, 1, 2, 3, 4', '1, 2, 3, 4', '2, 3, 4, 5'],
    correctIndex: 2,
    explanation:
      'range(start, stop) includes the start value (1) and stops right before the stop value (5), yielding 1, 2, 3, 4.',
  },
  {
    id: 'tp-types-1',
    conceptId: 'type_conversion',
    conceptLabel: 'Variables & Data Types',
    difficulty: 'beginner',
    question: 'What happens if you run age = input() and then compute age + 1 in Python?',
    codeSnippet: 'age = input("Age: ")\nprint(age + 1)',
    options: [
      'It adds 1 numerically',
      'It raises TypeError because input() returns a string (str), not an int',
      'It prints "age1"',
      'It triggers a SyntaxError',
    ],
    correctIndex: 1,
    explanation:
      'input() always returns text (str). Convert it with int(input()) before performing arithmetic with integers.',
  },
  {
    id: 'tp-syntax-1',
    conceptId: 'syntax_blocks',
    conceptLabel: 'Block Syntax & Structure',
    difficulty: 'beginner',
    question: 'Why does Python require a colon (:) at the end of an if or for header?',
    codeSnippet: 'if score >= 50:\n    print("Pass")',
    options: [
      'It is optional decorative punctuation',
      'It signals that an indented code block belongs to that header statement',
      'It terminates the program',
      'It converts the line into a comment',
    ],
    correctIndex: 1,
    explanation:
      'In Python, the colon introduces the indented suite of statements controlled by the if, for, while, or def header.',
  },
  {
    id: 'tp-func-1',
    conceptId: 'functions_iteration',
    conceptLabel: 'Functions & Return Values',
    difficulty: 'intermediate',
    question: 'What does a function return in Python or JavaScript if it prints a value but has no return statement?',
    codeSnippet: 'def double(x):\n    print(x * 2)\n\nres = double(5)',
    options: [
      '10',
      '0',
      'None (Python) / undefined (JavaScript)',
      'A SyntaxError occurs',
    ],
    correctIndex: 2,
    explanation:
      'print()/console.log() displays text to stdout, whereas return sends a value back to the caller. Without return, res receives None/undefined.',
  },
  {
    id: 'tp-scope-1',
    conceptId: 'variable_scope',
    conceptLabel: 'Variable Scope',
    difficulty: 'intermediate',
    question: 'What error occurs when you use a variable declared inside a function outside of it?',
    codeSnippet: 'def calc():\n    total = 42\ncalc()\nprint(total)',
    options: [
      'ZeroDivisionError',
      'NameError / ReferenceError because total is local to calc()',
      'IndexError',
      'It prints 42',
    ],
    correctIndex: 1,
    explanation:
      'Variables created inside a function have local scope and do not exist outside that function unless returned.',
  },
  {
    id: 'tp-cond-1',
    conceptId: 'conditions_logic',
    conceptLabel: 'Conditional Logic',
    difficulty: 'advanced',
    question: 'In C/C++ and Python, what is the difference between = and == inside an if statement?',
    codeSnippet: 'if (x == 10) { ... }',
    options: [
      'They are identical',
      '= assigns a value while == compares two values for equality',
      '== assigns a value while = compares',
      '== works only for strings',
    ],
    correctIndex: 1,
    explanation:
      'Single = is assignment; double == is equality comparison. Using = inside an if in C/C++ assigns x instead of testing equality.',
  },
  {
    id: 'tp-c-1',
    conceptId: 'c_pointers_arrays',
    conceptLabel: 'C Arrays & Semicolons',
    difficulty: 'beginner',
    question: 'In C, what happens when a loop runs `for (int i = 0; i <= 3; i++)` on `int arr[3] = {10, 20, 30};`?',
    codeSnippet: 'int arr[3] = {10, 20, 30};\nfor (int i = 0; i <= 3; i++) {\n    printf("%d\\n", arr[i]);\n}',
    options: [
      'It safely stops at index 2',
      'At i = 3 it reads out-of-bounds memory past arr[2] (undefined behavior)',
      'C automatically resizes arr to 4 elements',
      'The compiler always throws a syntax error',
    ],
    correctIndex: 1,
    explanation:
      'In C, arrays of size 3 have valid indices 0, 1, and 2. Using `i <= 3` accesses `arr[3]` out of bounds, reading garbage memory or causing a crash.',
  },
  {
    id: 'tp-cpp-1',
    conceptId: 'cpp_vectors_refs',
    conceptLabel: 'C++ Vectors & Types',
    difficulty: 'intermediate',
    question: 'What is the safest way in C++ to access an element of a std::vector with runtime bounds checking?',
    codeSnippet: 'std::vector<int> nums = {4, 8, 15};\nint val = nums.at(2);',
    options: [
      'nums[10] without checks',
      'nums.at(index), which throws std::out_of_range if invalid',
      'Using scanf on the vector',
      'Using sizeof(nums)',
    ],
    correctIndex: 1,
    explanation:
      'In C++, `nums[index]` skips bounds checks for speed, whereas `nums.at(index)` validates the index and raises `std::out_of_range` on invalid access.',
  },
  {
    id: 'tp-java-1',
    conceptId: 'java_oop_exceptions',
    conceptLabel: 'Java Objects & Exceptions',
    difficulty: 'intermediate',
    question: 'What exception is thrown when you call `.length()` on a String variable whose value is `null` in Java?',
    codeSnippet: 'String name = null;\nSystem.out.println(name.length());',
    options: [
      'ArithmeticException',
      'NullPointerException',
      'ArrayIndexOutOfBoundsException',
      'NumberFormatException',
    ],
    correctIndex: 1,
    explanation:
      'Calling an instance method or accessing a field on a `null` object reference in Java throws `NullPointerException`. Initialize or null-check first.',
  },
];
