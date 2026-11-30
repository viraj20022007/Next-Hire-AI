# Loops in C

Loops are used to execute a block of code repeatedly.

C provides:

- `for`
- `while`
- `do-while`

## for Loop

```c
for (initialization; condition; update) {
    // statements
}
```

Example:

```c
for (int i = 1; i <= 5; i++) {
    printf("%d\n", i);
}
```

## Output

```text
1
2
3
4
5
```

## while Loop

```c
while (condition) {
    // statements
}
```

Example:

```c
int i = 1;

while (i <= 5) {
    printf("%d\n", i);
    i++;
}
```

## do-while Loop

A `do-while` loop executes its body at least once.

```c
int i = 1;

do {
    printf("%d\n", i);
    i++;
} while (i <= 5);
```

## break

`break` terminates the nearest loop.

```c
for (int i = 1; i <= 10; i++) {

    if (i == 5) {
        break;
    }

    printf("%d\n", i);
}
```

## continue

`continue` skips the remaining statements of the current iteration.

```c
for (int i = 1; i <= 5; i++) {

    if (i == 3) {
        continue;
    }

    printf("%d\n", i);
}
```

## Nested Loops

A loop can contain another loop.

```c
for (int i = 1; i <= 3; i++) {

    for (int j = 1; j <= 3; j++) {
        printf("* ");
    }

    printf("\n");
}
```

## Practice

1. Print numbers from 1 to 100.
2. Print even numbers from 1 to 50.
3. Calculate the factorial of a number.
4. Print a multiplication table.
5. Reverse a number.