# Strings in C

C does not have a built-in string type. Strings are represented as arrays of characters terminated by a null character `'\0'`.

## Creating a String

```c
char name[] = "Sahil";
```

Memory contains:

```text
S a h i l \0
```

## Printing a String

```c
printf("%s", name);
```

## Reading a String

For a line of text, `fgets()` is generally safer than an unbounded `%s` input.

```c
char name[50];

fgets(name, sizeof(name), stdin);
```

## String Functions

Common functions are provided by `<string.h>`.

### strlen()

Returns the length of a string excluding the terminating null character.

```c
#include <string.h>

size_t length = strlen("Hello");
```

### strcpy()

Copies a string into another character array when the destination has sufficient space.

```c
char source[] = "Hello";
char destination[20];

strcpy(destination, source);
```

### strcat()

Appends one string to another when the destination has sufficient space.

```c
char first[20] = "Hello ";
char second[] = "World";

strcat(first, second);
```

### strcmp()

Compares two strings.

```c
if (strcmp("apple", "apple") == 0) {
    printf("Equal");
}
```

## Important Point

> Always ensure the destination array has enough space before using functions such as `strcpy()` or `strcat()`.

## Practice

1. Find the length of a string.
2. Reverse a string.
3. Check whether a string is a palindrome.
4. Count vowels in a string.
5. Compare two strings.