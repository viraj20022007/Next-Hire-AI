# Operators in C

Operators are symbols used to perform operations on values.

## Arithmetic Operators

| Operator | Meaning |
|---|---|
| `+` | Addition |
| `-` | Subtraction |
| `*` | Multiplication |
| `/` | Division |
| `%` | Remainder |

Example:

```c
int a = 10;
int b = 3;

printf("%d\n", a + b);
printf("%d\n", a - b);
printf("%d\n", a * b);
printf("%d\n", a / b);
printf("%d\n", a % b);
```

## Relational Operators

```text
<   >   <=   >=   ==   !=
```

Example:

```c
int a = 10;
int b = 20;

printf("%d", a < b);
```

## Logical Operators

| Operator | Meaning |
|---|---|
| `&&` | Logical AND |
| `||` | Logical OR |
| `!` | Logical NOT |

Example:

```c
if (age >= 18 && age <= 60) {
    printf("Valid age");
}
```

## Assignment Operators

```text
=
+=
-=
*=
/=
%=
```

Example:

```c
int x = 10;

x += 5;
```

Now `x` is `15`.

## Increment and Decrement

```c
x++;
x--;
```

## Conditional Operator

```c
condition ? value1 : value2;
```

Example:

```c
int max = (a > b) ? a : b;
```

## Practice

1. Calculate the remainder of two numbers.
2. Check whether two numbers are equal.
3. Find the larger of two numbers using `?:`.