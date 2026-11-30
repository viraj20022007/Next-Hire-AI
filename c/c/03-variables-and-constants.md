# Variables and Constants in C

## What is a Variable?

A variable is a named memory location used to store a value.

## Declaring a Variable

```c
int age;
```

## Assigning a Value

```c
age = 20;
```

## Declaration and Initialization

```c
int age = 20;
```

## Example

```c
#include <stdio.h>

int main() {

    int age = 20;

    printf("Age = %d", age);

    return 0;
}
```

## Output

```text
Age = 20
```

## Constants

A constant is a value that should not be modified during program execution.

### Using const

```c
const float PI = 3.14159;
```

Attempting to modify `PI` later is not allowed.

## Naming Rules

Variable names:

- Can contain letters, digits, and underscores.
- Cannot start with a digit.
- Cannot be a C keyword.
- Are case-sensitive.

Valid:

```text
age
student_name
marks1
_total
```

Invalid:

```text
1age
student-name
float
```

## Important Point

> C is case-sensitive. `Age`, `age`, and `AGE` are different identifiers.

## Practice

1. Create variables for name, age, and marks.
2. Create a constant for PI.
3. Write a program to calculate the area of a circle.