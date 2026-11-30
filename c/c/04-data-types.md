# Data Types in C

Data types specify the type of data that a variable can store.

## Basic Data Types

| Data Type | Typical Purpose |
|---|---|
| `char` | Character |
| `int` | Integer |
| `float` | Decimal number |
| `double` | Higher-precision decimal |
| `void` | No value |

The exact size of a type can depend on the compiler and platform.

## Integer

```c
int age = 20;
```

## Character

```c
char grade = 'A';
```

## Float

```c
float price = 99.50f;
```

## Double

```c
double pi = 3.1415926535;
```

## sizeof Operator

The `sizeof` operator returns the size of an object or type in bytes.

```c
#include <stdio.h>

int main() {

    printf("%zu\n", sizeof(int));
    printf("%zu\n", sizeof(char));
    printf("%zu\n", sizeof(float));
    printf("%zu\n", sizeof(double));

    return 0;
}
```

## Type Modifiers

Common type modifiers include:

- `short`
- `long`
- `signed`
- `unsigned`

Example:

```c
unsigned int age = 20;
long int population = 1000000;
```

## Practice

1. Declare one variable of each basic type.
2. Print their values.
3. Use `sizeof` to inspect their sizes.