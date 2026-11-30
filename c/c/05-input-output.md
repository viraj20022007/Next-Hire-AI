# Input and Output in C

C provides functions for reading input and displaying output.

## printf()

`printf()` is used to display formatted output.

```c
#include <stdio.h>

int main() {

    int age = 20;

    printf("Age = %d", age);

    return 0;
}
```

## Common Format Specifiers

| Specifier | Used For |
|---|---|
| `%d` | `int` |
| `%u` | `unsigned int` |
| `%f` | `float` output |
| `%lf` | `double` input with `scanf` |
| `%c` | `char` |
| `%s` | String |
| `%zu` | `size_t` |

## scanf()

`scanf()` can be used to read formatted input.

```c
#include <stdio.h>

int main() {

    int age;

    printf("Enter your age: ");
    scanf("%d", &age);

    printf("Your age is %d", age);

    return 0;
}
```

## Output

```text
Enter your age: 20
Your age is 20
```

## Why & is Used?

For most scalar variables, `scanf()` needs the address where the input should be stored.

```c
scanf("%d", &age);
```

## Character Input

```c
char ch;

scanf(" %c", &ch);
```

The space before `%c` helps skip whitespace left in the input stream.

## Practice

1. Read two integers and print their sum.
2. Read a character and print it.
3. Read a decimal number and print it.