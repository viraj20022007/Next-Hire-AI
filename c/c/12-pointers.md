# Pointers in C

A pointer is a variable that stores the address of another object.

## Creating a Pointer

```c
int age = 20;

int *ptr = &age;
```

Here:

- `age` stores `20`.
- `&age` gives the address of `age`.
- `ptr` stores that address.
- `*ptr` accesses the value stored at that address.

## Example

```c
#include <stdio.h>

int main() {

    int age = 20;
    int *ptr = &age;

    printf("Value = %d\n", age);
    printf("Value through pointer = %d\n", *ptr);

    return 0;
}
```

## Address Operator

The `&` operator obtains an object's address.

```c
int x = 10;

printf("%p", (void *)&x);
```

## Dereference Operator

The `*` operator can access the value pointed to by a valid pointer.

```c
printf("%d", *ptr);
```

## Pointer and Function

Pointers can allow a function to modify an object supplied by the caller.

```c
void changeValue(int *x) {
    *x = 100;
}
```

## NULL Pointer

A pointer that does not point to a valid object can be initialized to `NULL`.

```c
int *ptr = NULL;
```

Do not dereference a null pointer.

## Pointer Arithmetic

Pointer arithmetic can be used with pointers into arrays.

```c
int numbers[] = {10, 20, 30};

int *ptr = numbers;

printf("%d\n", *ptr);
printf("%d\n", *(ptr + 1));
```

## Important Point

> Dereferencing an invalid, dangling, or null pointer can cause undefined behavior.

## Practice

1. Print the address of a variable.
2. Modify a variable using a pointer.
3. Swap two numbers using pointers.
4. Traverse an array using a pointer.