# File Handling in C

C provides file-handling functions through `<stdio.h>`.

## FILE Pointer

Files are commonly accessed using a `FILE *`.

```c
FILE *file;
```

## fopen()

`fopen()` opens a file.

```c
FILE *file = fopen("data.txt", "r");
```

Always check whether the file was opened successfully.

```c
if (file == NULL) {
    printf("Unable to open file");
}
```

## Common File Modes

| Mode | Purpose |
|---|---|
| `r` | Read |
| `w` | Write |
| `a` | Append |
| `r+` | Read and write |
| `w+` | Write and read |
| `a+` | Append and read |

## Writing to a File

```c
#include <stdio.h>

int main() {

    FILE *file = fopen("data.txt", "w");

    if (file == NULL) {
        return 1;
    }

    fprintf(file, "Hello, C!");

    fclose(file);

    return 0;
}
```

## Reading from a File

```c
char buffer[100];

FILE *file = fopen("data.txt", "r");

if (file != NULL) {

    while (fgets(buffer, sizeof buffer, file) != NULL) {
        printf("%s", buffer);
    }

    fclose(file);
}
```

## fclose()

Always close a file when finished.

```c
fclose(file);
```

## Important Point

> File operations can fail. Always check return values where appropriate.

## Practice

1. Create a file and write five lines.
2. Read and display a file.
3. Append text to an existing file.
4. Count the number of lines in a file.