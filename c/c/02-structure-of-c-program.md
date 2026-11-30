# Structure of a C Program

A C program generally consists of several components such as header files, functions, declarations, statements, and comments.

## Basic Structure

```c
#include <stdio.h>

int main() {

    // Statements

    return 0;
}
```

## Header Files

Header files provide declarations for functions and other definitions.

Example:

```c
#include <stdio.h>
```

`stdio.h` provides functions such as:

- `printf()`
- `scanf()`
- `getchar()`
- `putchar()`

## main() Function

The `main()` function is where program execution begins.

```c
int main() {
    return 0;
}
```

## Statements

Statements are instructions executed by the program.

```c
printf("Hello");
```

## Comments

### Single-line Comment

```c
// This is a comment
```

### Multi-line Comment

```c
/*
   This is
   a multi-line comment
*/
```

## Semicolon

Most C statements end with a semicolon.

```c
int age = 20;
printf("%d", age);
```

## Practice

1. Write a C program containing comments.
2. Print your name and age.
3. Identify the header file used for `printf()`.