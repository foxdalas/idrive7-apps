/* SysV wrapper for the converter's internal basic-block convention. */
.text
#ifdef __APPLE__
.globl _invoke_backport
_invoke_backport:
#else
.globl invoke_backport
invoke_backport:
#endif
    pushq %rbx
    pushq %rbp
    pushq %r12
    pushq %r13
    pushq %r14
    pushq %r15
    subq $8, %rsp
    movq %rsi, %rbx
    movq %rbx, (%rsp)
    movl $0x12, %r12d
    movl $0x13, %r13d
    movl $0x14, %r14d
    movl $0x15, %r15d
    movl $0x99, %ebp
    callq *%rdi
    cmpq (%rsp), %rbx
    jne 1f
    cmpq $0x12, %r12
    jne 1f
    cmpq $0x13, %r13
    jne 1f
    cmpq $0x14, %r14
    jne 1f
    cmpq $0x15, %r15
    jne 1f
    testl %eax, %eax
    je 2f
    cmpl $0x99, %ebp
    je 2f
1:
    movl $-1, %eax
2:
    addq $8, %rsp
    popq %r15
    popq %r14
    popq %r13
    popq %r12
    popq %rbp
    popq %rbx
    retq
#ifndef __APPLE__
.section .note.GNU-stack,"",@progbits
#endif
