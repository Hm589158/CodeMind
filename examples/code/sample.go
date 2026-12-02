package main

import (
	"errors"
	"fmt"
)

type Stack struct {
	items []int
}

func (s *Stack) Push(v int) {
	s.items = append(s.items, v)
}

func (s *Stack) Pop() (int, error) {
	if len(s.items) == 0 {
		return 0, errors.New("empty")
	}
	v := s.items[len(s.items)-1]
	s.items = s.items[:len(s.items)-1]
	return v, nil
}

func main() {
	s := &Stack{}
	for i := 0; i < 3; i++ {
		s.Push(i * 10)
	}
	v, err := s.Pop()
	if err != nil {
		fmt.Println("error", err)
	}
	fmt.Println("popped", v)
}
