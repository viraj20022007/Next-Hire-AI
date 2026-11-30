# Conditional Statements in C

Conditional statements allow a program to make decisions.

## if Statement

```c
if (condition) {
    // statements
}
```

Example:

```c
int age = 20;

if (age >= 18) {
    printf("Adult");
}
```

## if-else

```c
if (condition) {
    // true
} else {
    // false
}
```

Example:

```c
int number = 10;

if (number % 2 == 0) {
    printf("Even");
} else {
    printf("Odd");
}
```

## else-if

```c
if (condition1) {

} else if (condition2) {

} else {

}
```

Example:

```c
int marks = 75;

if (marks >= 90) {
    printf("A");
} else if (marks >= 75) {
    printf("B");
} else if (marks >= 50) {
    printf("C");
} else {
    printf("Fail");
}
```

## Nested if

An `if` statement can be placed inside another `if`.

```c
if (age >= 18) {

    if (hasID) {
        printf("Allowed");
    }

}
```

## switch Statement

`switch` is useful when comparing an expression against multiple constant cases.

```c
int choice = 2;

switch (choice) {

    case 1:
        printf("Add");
        break;

    case 2:
        printf("Subtract");
        break;

    default:
        printf("Invalid choice");
}
```

## break

`break` exits the switch statement.

## default

`default` executes when no case matches.

## Practice

1. Check whether a number is positive, negative, or zero.
2. Find the largest of three numbers.
3. Create a simple calculator using `switch`.