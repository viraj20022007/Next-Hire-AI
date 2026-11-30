# Functions in C

A function is a reusable block of code that performs a specific task.

## Why Use Functions?

Functions help with:

- Code reuse
- Organization
- Readability
- Testing
- Maintenance

## Function Syntax

```c
return_type function_name(parameters) {
    // statements
}
```

## Example

```c
#include <stdio.h>

void greet() {
    printf("Hello!");
}

int main() {

    greet();

    return 0;
}
```

## Function with Parameters

```c
#include <stdio.h>

void add(int a, int b) {
    printf("Sum = %d", a + b);
}

int main() {

    add(10, 20);

    return 0;
}
```

## Function Returning a Value

```c
int add(int a, int b) {
    return a + b;
}
```

Usage:

```c
int result = add(10, 20);
```

## Function Prototype

A prototype tells the compiler about a function before its definition.

```c
int add(int, int);
```

## Recursion

A function calling itself is called recursion.

Example:

```c
int factorial(int n) {

    if (n <= 1) {
        return 1;
    }

    return n * factorial(n - 1);
}
```

## Important Point

> Every recursive function should have a base case to stop recursion.

## Practice

1. Write a function to calculate the square of a number.
2. Write a function to find the maximum of two numbers.
3. Write a recursive factorial function.