# Dynamic Memory Allocation in C

Dynamic memory allocation allows a program to request memory during runtime.

The main functions are:

- `malloc()`
- `calloc()`
- `realloc()`
- `free()`

They are declared in `<stdlib.h>`.

## malloc()

Allocates a block of uninitialized memory.

```c
int *numbers = malloc(5 * sizeof *numbers);
```

Always check whether allocation succeeded before using the memory.

```c
if (numbers == NULL) {
    return 1;
}
```

## calloc()

Allocates memory for multiple elements and initializes the allocated bytes to zero.

```c
int *numbers = calloc(5, sizeof *numbers);
```

## realloc()

Changes the size of an existing allocation.

```c
int *temp = realloc(numbers, 10 * sizeof *numbers);

if (temp != NULL) {
    numbers = temp;
}
```

## free()

Releases dynamically allocated memory.

```c
free(numbers);
numbers = NULL;
```

## Complete Example

```c
#include <stdio.h>
#include <stdlib.h>

int main() {

    int *numbers = malloc(5 * sizeof *numbers);

    if (numbers == NULL) {
        return 1;
    }

    for (int i = 0; i < 5; i++) {
        numbers[i] = i + 1;
    }

    for (int i = 0; i < 5; i++) {
        printf("%d ", numbers[i]);
    }

    free(numbers);

    return 0;
}
```

## Common Problems

Be careful about:

- Memory leaks
- Double `free`
- Use-after-free
- Buffer overflow
- Dereferencing `NULL`
- Losing the original pointer during `realloc`

## Important Point

> Every successful dynamic allocation should eventually have a corresponding `free()` when the memory is no longer needed.

## Practice

1. Dynamically allocate an integer array.
2. Resize an array using `realloc()`.
3. Dynamically create space for a structure.