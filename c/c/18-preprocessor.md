# C Preprocessor

The C preprocessor processes directives before the source code is compiled.

Preprocessor directives begin with `#`.

## #include

Used to include header files.

```c
#include <stdio.h>
```

## #define

Used to define macros.AIzaSyCcPXte5BtAK20mZFTUKWhKa7dZtsV3mtk

```c
#define PI 3.14159
```

Example:

```c
#define SQUARE(x) ((x) * (x))
```

## Conditional Compilation

Common directives include:

```c
#ifdef
#ifndef
#if
#else
#elif
#endif
```

Example:

```c
#define DEBUG

#ifdef DEBUG
printf("Debug mode\n");
#endif
```

## Header Guards

A common pattern for preventing multiple inclusion of a header is:

```c
#ifndef MY_HEADER_H
#define MY_HEADER_H

// declarations

#endif
```

## Macros

Macros perform textual substitution before compilation.

Example:

```c
#define MAX(a, b) ((a) > (b) ? (a) : (b))
```

## Important Point

> Macros are not type-safe functions. Parenthesize macro parameters and the complete expression carefully.

## Practice

1. Create a macro for PI.
2. Create a macro to find the maximum of two values.
3. Experiment with `#ifdef`.